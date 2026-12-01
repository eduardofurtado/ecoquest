// =====================================================================
// EcoQuest — API REST (Node.js + Express + MySQL)
//
// A API só faz SELECT e INSERT. Todas as regras da gamificação
// (CO2, XP, nível, desafios e conquistas) são executadas pelos
// TRIGGERS e PROCEDURES do banco (ver banco/ecoquest_mysql.sql).
//
// Rotas:
//   GET  /api/saude                         -> testa a conexão com o banco
//   GET  /api/estado                        -> todas as tabelas que o site usa
//   POST /api/registros                     -> registra um hábito
//   POST /api/desafios/:id/participantes    -> entra em um desafio
//   POST /api/conteudos/:id/conclusoes      -> conclui um conteúdo / quiz
// =====================================================================
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { criarPool, DB_HOST } from "./conexao.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pool = criarPool();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "site")));

// ---------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------
const rota = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    tratarErro(e, res);
  }
};

// Traduz os erros do MySQL em respostas HTTP
function tratarErro(e, res) {
  const mapa = {
    1062: [409, "Esse registro já existe."],                       // chave duplicada
    1452: [400, "Referência inválida (chave estrangeira)."],       // FK
    1216: [400, "Referência inválida (chave estrangeira)."],       // FK (usuário sem acesso aos detalhes)
    3819: [400, "Valor inválido (restrição CHECK)."],              // CHECK
    1048: [400, "Campo obrigatório não informado."],               // NOT NULL
    1265: [400, "Valor inválido para o campo."],
  };
  const [status, mensagem] = mapa[e.errno] || [500, "Erro interno no servidor."];
  if (status === 500) console.error(e);
  res.status(status).json({ erro: mensagem, detalhe: e.sqlMessage });
}

const ehId = (v) => Number.isInteger(v) && v > 0;
const ehData = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
function hojeLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------
app.get("/api/saude", rota(async (req, res) => {
  const [[linha]] = await pool.query("SELECT VERSION() AS versao, DATABASE() AS banco, CURRENT_DATE AS hoje");
  res.json({ ok: true, ...linha });
}));

// Devolve todas as tabelas que o site precisa (o banco é pequeno)
app.get("/api/estado", rota(async (req, res) => {
  const consultas = {
    nivel: "SELECT * FROM nivel ORDER BY xp_minimo",
    categoria: "SELECT * FROM categoria ORDER BY id",
    habito: "SELECT * FROM habito ORDER BY id",
    conquista: "SELECT * FROM conquista ORDER BY id",
    desafio: "SELECT * FROM desafio ORDER BY id",
    conteudo_educativo: "SELECT * FROM conteudo_educativo ORDER BY id",
    // senha_hash e e-mail nunca saem do servidor
    usuario: "SELECT id, nome, cidade, data_cadastro, xp_total, nivel_id FROM usuario ORDER BY id",
    usuario_desafio: "SELECT * FROM usuario_desafio",
    registro_habito: "SELECT * FROM registro_habito ORDER BY data_registro, id",
    usuario_conquista: "SELECT * FROM usuario_conquista",
    usuario_conteudo: "SELECT * FROM usuario_conteudo",
  };
  const estado = {};
  await Promise.all(
    Object.entries(consultas).map(async ([tabela, sql]) => {
      [estado[tabela]] = await pool.query(sql);
    }),
  );
  res.json(estado);
}));

// Registrar um hábito -> triggers calculam CO2, XP, nível, desafios e conquistas
app.post("/api/registros", rota(async (req, res) => {
  const { usuario_id, habito_id, quantidade, data_registro } = req.body ?? {};
  if (!ehId(usuario_id) || !ehId(habito_id) || typeof quantidade !== "number" || !ehData(data_registro)) {
    return res.status(400).json({ erro: "Envie usuario_id, habito_id, quantidade e data_registro (AAAA-MM-DD)." });
  }
  if (data_registro > hojeLocal()) {
    return res.status(400).json({ erro: "A data não pode ser no futuro." });
  }
  const [r] = await pool.execute(
    "INSERT INTO registro_habito (usuario_id, habito_id, data_registro, quantidade) VALUES (?, ?, ?, ?)",
    [usuario_id, habito_id, data_registro, quantidade],
  );
  const [[registro]] = await pool.execute("SELECT * FROM registro_habito WHERE id = ?", [r.insertId]);
  res.status(201).json(registro);
}));

// Participar de um desafio
app.post("/api/desafios/:id/participantes", rota(async (req, res) => {
  const desafio_id = Number(req.params.id);
  const { usuario_id } = req.body ?? {};
  if (!ehId(desafio_id) || !ehId(usuario_id)) return res.status(400).json({ erro: "Dados inválidos." });

  const [[desafio]] = await pool.execute("SELECT data_fim FROM desafio WHERE id = ?", [desafio_id]);
  if (!desafio) return res.status(404).json({ erro: "Desafio não encontrado." });
  if (desafio.data_fim < hojeLocal()) return res.status(400).json({ erro: "Esse desafio já terminou." });

  await pool.execute("INSERT INTO usuario_desafio (usuario_id, desafio_id) VALUES (?, ?)", [usuario_id, desafio_id]);
  res.status(201).json({ usuario_id, desafio_id, progresso: 0, status: "em_andamento" });
}));

// Concluir um conteúdo educativo (nota_quiz só para quizzes)
app.post("/api/conteudos/:id/conclusoes", rota(async (req, res) => {
  const conteudo_id = Number(req.params.id);
  const { usuario_id, nota_quiz = null } = req.body ?? {};
  if (!ehId(conteudo_id) || !ehId(usuario_id)) return res.status(400).json({ erro: "Dados inválidos." });
  if (nota_quiz !== null && typeof nota_quiz !== "number") return res.status(400).json({ erro: "nota_quiz deve ser um número." });

  await pool.execute(
    "INSERT INTO usuario_conteudo (usuario_id, conteudo_id, nota_quiz) VALUES (?, ?, ?)",
    [usuario_id, conteudo_id, nota_quiz],
  );
  res.status(201).json({ usuario_id, conteudo_id, nota_quiz });
}));

app.use("/api", (req, res) => res.status(404).json({ erro: "Rota não encontrada." }));

// ---------------------------------------------------------------------
const PORTA = Number(process.env.PORT || 3000);
const servidor = app.listen(PORTA, async () => {
  console.log(`EcoQuest rodando em http://localhost:${PORTA}`);
  try {
    await pool.query("SELECT 1");
    console.log(`Conectado ao MySQL em ${DB_HOST} (banco ${process.env.DB_NAME || "ecoquest"})`);
  } catch (e) {
    console.error(`NÃO foi possível conectar ao MySQL em ${DB_HOST}: ${e.message}`);
  }
});

servidor.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`\nA porta ${PORTA} já está em uso: a API provavelmente já está rodando em outro terminal.`);
    console.error(`Abra http://localhost:${PORTA}, ou feche o outro terminal (Ctrl+C) e rode "npm start" de novo.`);
    console.error(`Para descobrir quem está usando a porta:  lsof -i :${PORTA}\n`);
  } else {
    console.error(e);
  }
  process.exit(1);
});
