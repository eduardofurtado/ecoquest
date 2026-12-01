// =====================================================================
// Teste automático de integração: API -> MySQL -> triggers
//
//   npm test                 (API na porta do .env)
//   PORT=3001 npm test       (API rodando em outra porta)
//
// O teste tira uma "foto" dos dados do usuário 1, faz chamadas reais na
// API e no final DESFAZ tudo, deixando o banco igual ao que estava.
// A API precisa estar rodando (npm start) em outro terminal.
// =====================================================================
import { criarConexao } from "./conexao.js";

const BASE = process.env.API_URL || `http://localhost:${process.env.PORT || 3000}`;
const UID = 1;
const COR = process.stdout.isTTY
  ? { verde: "\x1b[32m", vermelho: "\x1b[31m", cinza: "\x1b[90m", negrito: "\x1b[1m", fim: "\x1b[0m" }
  : { verde: "", vermelho: "", cinza: "", negrito: "", fim: "" };

let passou = 0;
let falhou = 0;
function confere(nome, condicao, detalhe = "") {
  if (condicao) { passou++; console.log(`  ${COR.verde}✔${COR.fim} ${nome}${detalhe ? COR.cinza + "  " + detalhe + COR.fim : ""}`); }
  else { falhou++; console.log(`  ${COR.vermelho}✘ ${nome}${detalhe ? "  " + detalhe : ""}${COR.fim}`); }
}

async function chamar(metodo, rota, corpo) {
  const resp = await fetch(BASE + rota, {
    method: metodo,
    headers: corpo ? { "Content-Type": "application/json" } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: resp.status, dados: await resp.json().catch(() => ({})) };
}

function hoje() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------
// Foto e restauração dos dados do usuário de teste
// ---------------------------------------------------------------------
async function foto(db) {
  const q = async (sql) => (await db.query(sql, [UID]))[0];
  return {
    usuario: (await q("SELECT * FROM usuario WHERE id = ?"))[0],
    desafios: await q("SELECT * FROM usuario_desafio WHERE usuario_id = ? ORDER BY desafio_id"),
    conquistas: await q("SELECT * FROM usuario_conquista WHERE usuario_id = ? ORDER BY conquista_id"),
    conteudos: await q("SELECT * FROM usuario_conteudo WHERE usuario_id = ? ORDER BY conteudo_id"),
    registros: await q("SELECT * FROM registro_habito WHERE usuario_id = ? ORDER BY id"),
  };
}

async function restaurar(db, f) {
  await db.beginTransaction();
  try {
    const maxId = f.registros.reduce((m, r) => Math.max(m, r.id), 0);
    await db.query("DELETE FROM registro_habito WHERE usuario_id = ? AND id > ?", [UID, maxId]);
    await db.query("DELETE FROM usuario_conteudo WHERE usuario_id = ? AND conteudo_id NOT IN (?)", [UID, f.conteudos.map((c) => c.conteudo_id).concat(0)]);
    await db.query("DELETE FROM usuario_conquista WHERE usuario_id = ? AND conquista_id NOT IN (?)", [UID, f.conquistas.map((c) => c.conquista_id).concat(0)]);
    await db.query("DELETE FROM usuario_desafio WHERE usuario_id = ? AND desafio_id NOT IN (?)", [UID, f.desafios.map((d) => d.desafio_id).concat(0)]);
    for (const d of f.desafios) {
      await db.query("UPDATE usuario_desafio SET progresso = ?, status = ?, data_conclusao = ? WHERE usuario_id = ? AND desafio_id = ?",
        [d.progresso, d.status, d.data_conclusao, UID, d.desafio_id]);
    }
    await db.query("UPDATE usuario SET xp_total = ?, nivel_id = ? WHERE id = ?", [f.usuario.xp_total, f.usuario.nivel_id, UID]);
    await db.commit();
  } catch (e) {
    await db.rollback();
    throw e;
  }
}

// XP que os triggers deveriam ter dado: XP da ação + recompensas de desafios concluídos + bônus de conquistas novas
async function xpEsperado(db, antes, depois, xpDaAcao) {
  const novosDesafios = depois.desafios.filter((d) => d.status === "concluido" && antes.desafios.find((a) => a.desafio_id === d.desafio_id)?.status !== "concluido");
  const novasConquistas = depois.conquistas.filter((c) => !antes.conquistas.some((a) => a.conquista_id === c.conquista_id));
  let total = xpDaAcao;
  const nomes = [];
  for (const d of novosDesafios) {
    const [[x]] = await db.query("SELECT titulo, xp_recompensa FROM desafio WHERE id = ?", [d.desafio_id]);
    total += x.xp_recompensa; nomes.push(`desafio "${x.titulo}" +${x.xp_recompensa}`);
  }
  for (const c of novasConquistas) {
    const [[x]] = await db.query("SELECT nome, xp_bonus FROM conquista WHERE id = ?", [c.conquista_id]);
    total += x.xp_bonus; nomes.push(`conquista "${x.nome}" +${x.xp_bonus}`);
  }
  return { total, nomes, novasConquistas };
}

const nivelCorreto = async (db, xp) => (await db.query("SELECT id FROM nivel WHERE xp_minimo <= ? ORDER BY xp_minimo DESC LIMIT 1", [xp]))[0][0].id;

// ---------------------------------------------------------------------
async function main() {
  console.log(`${COR.negrito}Teste da API EcoQuest${COR.fim} ${COR.cinza}(${BASE})${COR.fim}\n`);

  try {
    await fetch(BASE + "/api/saude");
  } catch {
    console.log(`${COR.vermelho}A API não está respondendo em ${BASE}. Rode "npm start" em outro terminal.${COR.fim}`);
    process.exit(1);
  }

  const db = await criarConexao();
  const original = await foto(db);

  try {
    console.log(`${COR.negrito}1. Leitura${COR.fim}`);
    const saude = await chamar("GET", "/api/saude");
    confere("GET /api/saude conecta no MySQL", saude.status === 200 && saude.dados.ok, `MySQL ${saude.dados.versao}`);
    const estado = await chamar("GET", "/api/estado");
    confere("GET /api/estado devolve as 11 tabelas", Object.keys(estado.dados).length === 11);
    confere("senha_hash e e-mail não são enviados", estado.dados.usuario?.every((u) => !("senha_hash" in u) && !("email" in u)));

    console.log(`\n${COR.negrito}2. Validação (dados inválidos são recusados)${COR.fim}`);
    const reg = (corpo) => chamar("POST", "/api/registros", { usuario_id: UID, habito_id: 7, quantidade: 1, data_registro: hoje(), ...corpo });
    let r = await reg({ quantidade: 0 });
    confere("quantidade 0 → 400 (CHECK do banco)", r.status === 400, r.dados.detalhe);
    r = await reg({ habito_id: 999 });
    confere("hábito inexistente → 400 (chave estrangeira)", r.status === 400);
    r = await reg({ data_registro: "2099-01-01" });
    confere("data no futuro → 400", r.status === 400);
    r = await chamar("POST", "/api/desafios/1/participantes", { usuario_id: UID });
    confere("entrar 2× no mesmo desafio → 409 (PK composta)", r.status === 409);
    r = await chamar("POST", "/api/conteudos/1/conclusoes", { usuario_id: UID, nota_quiz: 11 });
    confere("nota 11 → recusada", r.status === 400 || r.status === 409);
    r = await chamar("GET", "/api/rota-que-nao-existe");
    confere("rota inexistente → 404", r.status === 404);

    console.log(`\n${COR.negrito}3. Registrar hábito dispara os triggers${COR.fim}`);
    const [[desafio2]] = await db.query("SELECT * FROM desafio WHERE id = 2");
    const data = hoje() < desafio2.data_fim ? hoje() : desafio2.data_fim; // data dentro do desafio "Prato Verde"
    let antes = await foto(db);
    r = await reg({ data_registro: data });
    let depois = await foto(db);
    confere("POST /api/registros → 201", r.status === 201, `registro id ${r.dados.id} em ${data}`);
    confere("trigger calculou o CO₂ (1 × −2,4 = −2,4 kg)", r.dados.co2_kg === -2.4, `co2_kg = ${r.dados.co2_kg}`);
    const ud2a = antes.desafios.find((d) => d.desafio_id === 2);
    const ud2d = depois.desafios.find((d) => d.desafio_id === 2);
    if (ud2a && ud2a.status === "em_andamento") {
      confere("progresso do desafio “Prato Verde” subiu 1", ud2d.progresso === ud2a.progresso + 1, `${ud2a.progresso} → ${ud2d.progresso} (${ud2d.status})`);
    }
    let esp = await xpEsperado(db, antes, depois, 8);
    const ganho1 = depois.usuario.xp_total - antes.usuario.xp_total;
    confere("XP somado pelos triggers está correto", ganho1 === esp.total, `+${ganho1} XP = hábito +8${esp.nomes.length ? ", " + esp.nomes.join(", ") : ""}`);
    confere("nível coerente com o XP", depois.usuario.nivel_id === await nivelCorreto(db, depois.usuario.xp_total), `nível ${antes.usuario.nivel_id} → ${depois.usuario.nivel_id}`);

    console.log(`\n${COR.negrito}4. Concluir quiz com nota 10${COR.fim}`);
    const [quizzes] = await db.query("SELECT id, titulo, xp FROM conteudo_educativo WHERE tipo = 'quiz' AND id NOT IN (SELECT conteudo_id FROM usuario_conteudo WHERE usuario_id = ?)", [UID]);
    if (!quizzes.length) {
      console.log(`  ${COR.cinza}(pulado: o usuário já fez todos os quizzes)${COR.fim}`);
    } else {
      const quiz = quizzes[0];
      antes = await foto(db);
      r = await chamar("POST", `/api/conteudos/${quiz.id}/conclusoes`, { usuario_id: UID, nota_quiz: 10 });
      depois = await foto(db);
      confere(`POST /api/conteudos/${quiz.id}/conclusoes → 201`, r.status === 201, quiz.titulo);
      esp = await xpEsperado(db, antes, depois, quiz.xp);
      const ganho2 = depois.usuario.xp_total - antes.usuario.xp_total;
      confere("XP do quiz + conquistas está correto", ganho2 === esp.total, `+${ganho2} XP = quiz +${quiz.xp}${esp.nomes.length ? ", " + esp.nomes.join(", ") : ""}`);
      confere("conquista “Mestre do Quiz” foi concedida", depois.conquistas.some((c) => c.conquista_id === 7));
      r = await chamar("POST", `/api/conteudos/${quiz.id}/conclusoes`, { usuario_id: UID, nota_quiz: 10 });
      confere("concluir o mesmo quiz de novo → 409 (não dá XP 2×)", r.status === 409);
    }

    console.log(`\n${COR.negrito}5. Participar de um desafio${COR.fim}`);
    const [livres] = await db.query("SELECT id, titulo FROM desafio WHERE data_fim >= CURRENT_DATE AND id NOT IN (SELECT desafio_id FROM usuario_desafio WHERE usuario_id = ?)", [UID]);
    if (!livres.length) {
      console.log(`  ${COR.cinza}(pulado: não há desafio aberto em que o usuário ainda não esteja)${COR.fim}`);
    } else {
      r = await chamar("POST", `/api/desafios/${livres[0].id}/participantes`, { usuario_id: UID });
      const [[ud]] = await db.query("SELECT * FROM usuario_desafio WHERE usuario_id = ? AND desafio_id = ?", [UID, livres[0].id]);
      confere(`POST /api/desafios/${livres[0].id}/participantes → 201`, r.status === 201 && ud?.progresso === 0 && ud?.status === "em_andamento", livres[0].titulo);
    }
  } finally {
    console.log(`\n${COR.negrito}6. Limpeza${COR.fim}`);
    await restaurar(db, original);
    const final = await foto(db);
    confere("banco voltou exatamente ao estado original", JSON.stringify(final) === JSON.stringify(original));
    await db.end();
  }

  console.log(`\n${falhou ? COR.vermelho : COR.verde}${COR.negrito}${passou} passaram, ${falhou} falharam${COR.fim}`);
  process.exit(falhou ? 1 : 0);
}

main().catch((e) => {
  console.error(`${COR.vermelho}Erro inesperado no teste:${COR.fim}`, e);
  process.exit(1);
});
