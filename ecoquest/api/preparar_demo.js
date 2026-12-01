// =====================================================================
// Prepara o banco para a apresentação:  npm run demo
//
// Os dados de exemplo têm datas fixas. Se a apresentação for dias depois,
// o gráfico de 7 dias e o "CO2 do mês" ficam vazios e os desafios encerram.
// Este script avança TODAS as datas pelo mesmo número de dias, para que o
// último registro do usuário 1 fique em "ontem". Assim, ao registrar algo
// hoje na apresentação, a sequência de dias continua e tudo parece atual.
// Rodar várias vezes não tem problema: se as datas já estão em dia, nada muda.
// =====================================================================
import { criarConexao } from "./conexao.js";

const COLUNAS = [
  ["usuario", "data_cadastro"],
  ["registro_habito", "data_registro"],
  ["desafio", "data_inicio"],
  ["desafio", "data_fim"],
  ["usuario_desafio", "data_conclusao"],
  ["usuario_conquista", "data_obtida"],
  ["usuario_conteudo", "data_conclusao"],
];

const db = await criarConexao();

const [[{ ultima, dias }]] = await db.query(`
  SELECT MAX(data_registro) AS ultima,
         DATEDIFF(CURRENT_DATE - INTERVAL 1 DAY, MAX(data_registro)) AS dias
    FROM registro_habito WHERE usuario_id = 1`);

if (dias > 0) {
  await db.beginTransaction();
  try {
    for (const [tabela, coluna] of COLUNAS) {
      await db.query(`UPDATE ${tabela} SET ${coluna} = ${coluna} + INTERVAL ? DAY WHERE ${coluna} IS NOT NULL`, [dias]);
    }
    await db.commit();
    console.log(`✔ Datas avançadas ${dias} dia(s): o último registro passou de ${ultima} para ontem.`);
  } catch (e) {
    await db.rollback();
    console.error("✘ Erro ao atualizar as datas (nada foi alterado):", e.sqlMessage || e.message);
    process.exit(1);
  }
} else {
  console.log(`✔ As datas já estão em dia (último registro: ${ultima}). Nada foi alterado.`);
}

// Resumo do que vai aparecer no site
const [[lucas]] = await db.query(`
  SELECT u.nome, u.xp_total, n.nome AS nivel FROM usuario u JOIN nivel n ON n.id = u.nivel_id WHERE u.id = 1`);
const [[semana]] = await db.query(`
  SELECT COUNT(*) AS registros, COUNT(DISTINCT data_registro) AS dias
    FROM registro_habito WHERE usuario_id = 1 AND data_registro >= CURRENT_DATE - INTERVAL 6 DAY`);
const [desafios] = await db.query(`
  SELECT d.titulo, ud.progresso, d.meta, ud.status, d.data_fim
    FROM usuario_desafio ud JOIN desafio d ON d.id = ud.desafio_id
   WHERE ud.usuario_id = 1 ORDER BY d.id`);

console.log(`\nUsuário da demonstração: ${lucas.nome} — ${lucas.xp_total} XP, nível ${lucas.nivel}`);
console.log(`Últimos 7 dias: ${semana.registros} registros em ${semana.dias} dias diferentes`);
console.log("Desafios:");
const [[{ hoje }]] = await db.query("SELECT CURRENT_DATE AS hoje");
for (const d of desafios) {
  const situacao = d.status === "concluido" ? "concluído" : d.data_fim < hoje ? "encerrado" : `termina em ${d.data_fim}`;
  console.log(`  • ${d.titulo}: ${d.progresso}/${d.meta} (${situacao})`);
}
await db.end();
