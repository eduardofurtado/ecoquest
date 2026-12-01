// =====================================================================
// Terminal de consultas SQL do EcoQuest (SOMENTE LEITURA)
//
//   npm run sql                          -> modo interativo
//   npm run sql -- "SELECT * FROM nivel" -> roda uma consulta e sai
//
// Cada consulta roda dentro de START TRANSACTION READ ONLY ... ROLLBACK,
// então o próprio MySQL recusa INSERT/UPDATE/DELETE. Para alterar dados
// use o MySQL Workbench (como root).
// =====================================================================
import fs from "node:fs";
import readline from "node:readline";
import { criarConexao, DB_HOST, DB_NAME } from "./conexao.js";

const COR = process.stdout.isTTY
  ? { verde: "\x1b[32m", amarelo: "\x1b[33m", vermelho: "\x1b[31m", cinza: "\x1b[90m", negrito: "\x1b[1m", fim: "\x1b[0m" }
  : { verde: "", amarelo: "", vermelho: "", cinza: "", negrito: "", fim: "" };

const LARGURA_MAX = 40; // corta textos muito longos nas colunas

// Largura visual aproximada (emojis ocupam 2 colunas no terminal)
function largura(texto) {
  let n = 0;
  for (const ch of texto) {
    if (/\p{Extended_Pictographic}/u.test(ch)) n += 2;
    else if (/[‍️̀-ͯ]/.test(ch)) n += 0;
    else n += 1;
  }
  return n;
}
const completar = (texto, w, direita) => {
  const espaco = " ".repeat(Math.max(0, w - largura(texto)));
  return direita ? espaco + texto : texto + espaco;
};

function formatarValor(v) {
  if (v === null || v === undefined) return "NULL";
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v)) return `<${v.length} bytes>`;
  if (typeof v === "object") return JSON.stringify(v);
  let s = String(v).replace(/\s+/g, " ");
  if ([...s].length > LARGURA_MAX) s = [...s].slice(0, LARGURA_MAX - 1).join("") + "…";
  return s;
}

function imprimirTabela(linhas, campos) {
  const nomes = campos.map((c) => c.name);
  const celulas = linhas.map((l) => nomes.map((n) => formatarValor(l[n])));
  const numerica = nomes.map((n) => linhas.length > 0 && linhas.every((l) => l[n] === null || typeof l[n] === "number"));
  const w = nomes.map((n, i) => Math.max(largura(n), ...celulas.map((c) => largura(c[i]))));
  const sep = "+" + w.map((x) => "-".repeat(x + 2)).join("+") + "+";

  console.log(sep);
  console.log("| " + nomes.map((n, i) => COR.negrito + completar(n, w[i]) + COR.fim).join(" | ") + " |");
  console.log(sep);
  for (const c of celulas) {
    console.log("| " + c.map((v, i) => (v === "NULL" ? COR.cinza : "") + completar(v, w[i], numerica[i]) + (v === "NULL" ? COR.fim : "")).join(" | ") + " |");
  }
  console.log(sep);
}

// Atalhos do modo interativo
const ATALHOS = {
  "\\t": "SHOW FULL TABLES",
  "\\v": "SHOW FULL TABLES WHERE Table_type = 'VIEW'",
  "\\tr": "SELECT TRIGGER_NAME AS gatilho, ACTION_TIMING AS momento, EVENT_MANIPULATION AS evento, EVENT_OBJECT_TABLE AS tabela FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY tabela",
  "\\p": "SELECT ROUTINE_NAME AS procedure_nome, CREATED AS criada FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE()",
  "\\fk": "SELECT TABLE_NAME AS tabela, COLUMN_NAME AS coluna, REFERENCED_TABLE_NAME AS referencia, REFERENCED_COLUMN_NAME AS coluna_ref FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY tabela",
};

const AJUDA = `
${COR.negrito}Comandos${COR.fim}
  ${COR.verde}SELECT ... ;${COR.fim}     roda uma consulta (pode ocupar várias linhas; termine com ;)
  ${COR.verde}\\t${COR.fim}               lista as tabelas e views
  ${COR.verde}\\d tabela${COR.fim}        mostra as colunas de uma tabela (DESCRIBE)
  ${COR.verde}\\v${COR.fim}               lista só as views
  ${COR.verde}\\tr${COR.fim}              lista os triggers
  ${COR.verde}\\p${COR.fim}               lista as procedures
  ${COR.verde}\\fk${COR.fim}              lista as chaves estrangeiras
  ${COR.verde}\\ajuda${COR.fim}           mostra esta ajuda
  ${COR.verde}\\q${COR.fim}               sai

${COR.negrito}Exemplos${COR.fim}
  SELECT * FROM vw_ranking;
  SELECT * FROM vw_pegada_mensal WHERE usuario_id = 1;
  SELECT h.descricao, COUNT(*) AS vezes FROM registro_habito r JOIN habito h ON h.id = r.habito_id GROUP BY h.descricao ORDER BY vezes DESC;
`;

async function executar(conexao, sql) {
  const inicio = performance.now();
  await conexao.query("START TRANSACTION READ ONLY");
  try {
    const [resultado, campos] = await conexao.query(sql);
    const ms = Math.round(performance.now() - inicio);
    if (Array.isArray(resultado) && campos) {
      if (resultado.length) imprimirTabela(resultado, campos);
      console.log(`${COR.cinza}${resultado.length} linha(s) em ${ms} ms${COR.fim}`);
      return resultado.length;
    } else {
      console.log(`${COR.cinza}OK em ${ms} ms${COR.fim}`);
    }
  } catch (e) {
    if (e.errno === 1792) {
      console.log(`${COR.amarelo}Este terminal é somente leitura: INSERT, UPDATE e DELETE não são permitidos aqui.${COR.fim}`);
      console.log(`${COR.cinza}Para alterar dados, use o MySQL Workbench conectado como root.${COR.fim}`);
    } else if (e.errno === 1142 || e.errno === 1044) {
      console.log(`${COR.amarelo}Sem permissão: o usuário da aplicação só enxerga o banco ${DB_NAME}.${COR.fim}`);
    } else {
      console.log(`${COR.vermelho}Erro ${e.errno ?? ""}: ${e.sqlMessage || e.message}${COR.fim}`);
    }
  } finally {
    await conexao.query("ROLLBACK").catch(() => {});
  }
}

// O usuário da aplicação não tem o privilégio TRIGGER (de propósito), então o
// MySQL esconde triggers e procedures dele. Nesse caso lemos a lista do script SQL.
function listarDoScript(tipo) {
  let script;
  try {
    script = fs.readFileSync(new URL("../banco/ecoquest_mysql.sql", import.meta.url), "utf8");
  } catch {
    return;
  }
  const linhas = [];
  if (tipo === "\\tr") {
    const re = /CREATE TRIGGER (\w+)\s+(BEFORE|AFTER) (INSERT|UPDATE|DELETE) ON (\w+)/g;
    for (const [, gatilho, momento, evento, tabela] of script.matchAll(re)) linhas.push({ gatilho, momento, evento, tabela });
  } else {
    const re = /CREATE PROCEDURE (\w+)\(([^)]*)\)/g;
    for (const [, procedure_nome, parametros] of script.matchAll(re)) linhas.push({ procedure_nome, parametros: parametros.replace(/\s+/g, " ") });
  }
  if (!linhas.length) return;
  console.log(`${COR.cinza}O usuário da aplicação não tem permissão para listar isso no banco; lista lida de banco/ecoquest_mysql.sql:${COR.fim}`);
  imprimirTabela(linhas, Object.keys(linhas[0]).map((name) => ({ name })));
}

async function rodarAtalho(conexao, cmd) {
  const limpo = cmd.trim().replace(/;$/, "");
  const linhas = await executar(conexao, traduzirAtalho(cmd));
  if ((limpo === "\\tr" || limpo === "\\p") && linhas === 0) listarDoScript(limpo);
}

function traduzirAtalho(cmd) {
  const limpo = cmd.trim().replace(/;$/, "");
  if (ATALHOS[limpo]) return ATALHOS[limpo];
  const d = limpo.match(/^\\d\s+([A-Za-z0-9_]+)$/);
  if (d) return `DESCRIBE \`${d[1]}\``;
  return null;
}

async function main() {
  let conexao;
  try {
    conexao = await criarConexao();
  } catch (e) {
    console.error(`${COR.vermelho}Não foi possível conectar ao MySQL em ${DB_HOST}: ${e.message}${COR.fim}`);
    console.error("Verifique se o serviço MySQL80 está rodando no Windows.");
    process.exit(1);
  }

  // Modo "uma consulta só": npm run sql -- "SELECT ..."
  const argumento = process.argv.slice(2).join(" ").trim();
  if (argumento) {
    if (traduzirAtalho(argumento)) await rodarAtalho(conexao, argumento);
    else await executar(conexao, argumento);
    await conexao.end();
    return;
  }

  // Modo interativo
  console.log(`${COR.verde}${COR.negrito}EcoQuest — terminal SQL${COR.fim} ${COR.cinza}(banco ${DB_NAME} em ${DB_HOST}, somente leitura)${COR.fim}`);
  console.log(`Digite ${COR.verde}\\ajuda${COR.fim} para ver os comandos ou ${COR.verde}\\q${COR.fim} para sair.\n`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "ecoquest> " });
  let buffer = "";
  let ocupado = Promise.resolve();
  rl.prompt();

  rl.on("line", (linha) => {
    ocupado = ocupado.then(async () => {
      const t = linha.trim();
      if (!buffer && (t === "\\q" || t === "sair" || t === "exit" || t === "quit")) return rl.close();
      if (!buffer && (t === "\\ajuda" || t === "\\h" || t === "ajuda" || t === "help")) {
        console.log(AJUDA);
      } else if (!buffer && t.startsWith("\\")) {
        if (traduzirAtalho(t)) await rodarAtalho(conexao, t);
        else console.log(`${COR.amarelo}Comando desconhecido. Digite \\ajuda.${COR.fim}`);
      } else if (t) {
        buffer += (buffer ? "\n" : "") + linha;
        if (t.endsWith(";")) {
          const sql = buffer.trim().replace(/;+$/, "");
          buffer = "";
          await executar(conexao, sql);
        }
      }
      rl.setPrompt(buffer ? "      -> " : "ecoquest> ");
      rl.prompt();
    });
  });

  rl.on("close", async () => {
    await ocupado;
    await conexao.end();
    console.log("Até mais! 🌱");
    process.exit(0);
  });
}

main();
