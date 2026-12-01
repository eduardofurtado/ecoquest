// Configuração da conexão com o MySQL, usada pela API (server.js)
// e pelo terminal de consultas (consulta.js).
import mysql from "mysql2/promise";
import fs from "node:fs";

// No WSL2 o MySQL roda no Windows, que é o "gateway padrão" da rede virtual.
// Lemos o IP dele em /proc/net/route (o IP muda quando o computador reinicia).
function ipDoWindows() {
  try {
    const linhas = fs.readFileSync("/proc/net/route", "utf8").trim().split("\n").slice(1);
    for (const linha of linhas) {
      const [, destino, gateway] = linha.trim().split(/\s+/);
      if (destino === "00000000") {
        return gateway.match(/../g).reverse().map((h) => parseInt(h, 16)).join(".");
      }
    }
  } catch {
    // fora do Linux/WSL: usa localhost
  }
  return "127.0.0.1";
}

export const DB_HOST = !process.env.DB_HOST || process.env.DB_HOST === "auto" ? ipDoWindows() : process.env.DB_HOST;
export const DB_NAME = process.env.DB_NAME || "ecoquest";

export const configuracao = {
  host: DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: DB_NAME,
  charset: "utf8mb4",
  dateStrings: true,     // DATE volta como "2026-11-29" (sem problema de fuso horário)
  decimalNumbers: true,  // DECIMAL volta como número, não como texto
};

export const criarPool = () => mysql.createPool({ ...configuracao, connectionLimit: 5 });
export const criarConexao = () => mysql.createConnection(configuracao);
