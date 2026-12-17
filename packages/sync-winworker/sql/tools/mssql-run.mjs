// Führt SQL-Dateien (Batches mit GO getrennt) gegen einen SQL Server aus. Nur für lokale Testserver.
// Verbindung über Umgebungsvariablen: MSSQL_HOST (127.0.0.1), MSSQL_PORT (1433), MSSQL_USER (sa), MSSQL_PASSWORD.
// CLI: node mssql-run.mjs <datei.sql> [...]   (gibt PRINT-Meldungen, Ergebniszeilen und Fehler aus)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sql from "mssql";

export async function connect() {
  if (!process.env.MSSQL_PASSWORD) throw new Error("MSSQL_PASSWORD fehlt.");
  return sql.connect({
    server: process.env.MSSQL_HOST ?? "127.0.0.1",
    port: Number(process.env.MSSQL_PORT ?? 1433),
    user: process.env.MSSQL_USER ?? "sa",
    password: process.env.MSSQL_PASSWORD,
    database: "master",
    requestTimeout: 0,
    options: { encrypt: true, trustServerCertificate: true },
  });
}

export const splitBatches = (text) =>
  text
    .replace(/^﻿/, "")
    .split(/^\s*GO\s*$/im)
    .filter((b) => b.trim());

/** Führt alle Batches aus. Liefert { messages, rows, errors }; bricht bei Fehlern nicht ab. */
export async function runSql(pool, text, { log = false } = {}) {
  const result = { messages: [], rows: [], errors: [] };
  for (const b of splitBatches(text)) {
    const req = pool.request();
    req.on("info", (i) => {
      result.messages.push(i.message);
      if (log) console.log(`  ${i.message}`);
    });
    try {
      const r = await req.batch(b);
      for (const rs of r.recordsets) {
        result.rows.push(rs);
        if (log) console.log(`  ${JSON.stringify(rs)}`);
      }
    } catch (e) {
      result.errors.push(`${e.number}: ${e.message}`);
      if (log) console.log(`  FEHLER ${e.number}: ${e.message}`);
    }
  }
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pool = await connect();
  let failed = false;
  for (const file of process.argv.slice(2)) {
    console.log(`== ${file}`);
    const r = await runSql(pool, readFileSync(file, "utf8"), { log: true });
    if (r.errors.length) failed = true;
  }
  await pool.close();
  process.exit(failed ? 1 : 0);
}
