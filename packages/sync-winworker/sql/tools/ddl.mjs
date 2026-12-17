// Liest DBeaver-DDL-Exporte der WinWorker-DBs (eine Datei pro DB, z. B. WinWorker_Adressen_Standard.sql).
// Die Exporte enthalten nur Struktur, keine Daten. Sie liegen lokal und sind per .gitignore ausgeschlossen.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const stripName = (s) => s.replace(/^\w+\.dbo\./, "").replace(/^\[|\]$/g, "");

/** Modell: { [db]: { tables: { [tabelle]: { cols: [{ n, t, nn }], pk: [], uniq: [] } }, fkCount, collations } } */
export function parseDdlDir(dir) {
  const model = {};
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    const db = f.replace(/\.sql$/, "");
    const text = readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n");
    const tables = {};
    for (const m of text.matchAll(/CREATE TABLE (.+?) \(\n([\s\S]*?)\n\);/g)) {
      const cols = [];
      let pk = [];
      for (const raw of m[2].split("\n")) {
        const line = raw.trim().replace(/,$/, "");
        if (!line) continue;
        const pkm = /^CONSTRAINT \S+ PRIMARY KEY \((.*)\)/.exec(line);
        if (pkm) {
          pk = pkm[1].split(",").map((s) => s.trim());
          continue;
        }
        if (/^CONSTRAINT/.test(line)) continue;
        const cm = /^(\[[^\]]+\]|\S+) (.+?)(?: COLLATE \S+)?( NOT NULL| NULL)?(?: DEFAULT .*)?$/.exec(line);
        if (!cm) throw new Error(`Spalte nicht erkannt in ${db}: ${line}`);
        cols.push({
          n: stripName(cm[1]),
          t: cm[2].replace(/ COLLATE \S+/, "").replace(/ IDENTITY.*/, " IDENTITY"),
          nn: cm[3] === " NOT NULL",
        });
      }
      tables[stripName(m[1])] = { cols, pk, uniq: [] };
    }
    for (const m of text.matchAll(/CREATE UNIQUE NONCLUSTERED INDEX (\S+) ON (.+?) \(([^)]*)\)/g)) {
      const t = tables[stripName(m[2])];
      if (t)
        t.uniq.push(
          m[3]
            .replace(/\s+(ASC|DESC)/g, "")
            .replace(/\s+/g, " ")
            .trim(),
        );
    }
    const collations = [...new Set([...text.matchAll(/COLLATE (\S+)/g)].map((x) => x[1]))];
    model[db] = { tables, fkCount: [...text.matchAll(/FOREIGN KEY/g)].length, collations };
  }
  return model;
}

/** Wandelt die Exporte in ein GO-getrenntes Skript, das die DBs leer neu anlegt (nur für Testserver). */
export function ddlToBatches(dir) {
  const parts = [];
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    const db = f.replace(/\.sql$/, "");
    parts.push(
      `IF DB_ID(N'${db}') IS NOT NULL BEGIN ALTER DATABASE [${db}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${db}]; END`,
    );
    parts.push(`CREATE DATABASE [${db}] COLLATE Latin1_General_CI_AS`);
    const text = readFileSync(join(dir, f), "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/ALTER VIEW[\s\S]*?(?=\n-- |\n*$)/g, "");
    let buf = [];
    for (const l of text.split("\n")) {
      if (/^\s*--/.test(l) || /^CREATE SCHEMA/.test(l)) continue;
      buf.push(l.replace("ON [PRIMARY ]", "ON [PRIMARY]"));
      if (/;\s*$/.test(l)) {
        const stmt = buf.join("\n").trim();
        if (stmt) parts.push(`USE [${db}];\n${stmt}`);
        buf = [];
      }
    }
  }
  return `${parts.join("\nGO\n")}\nGO\n`;
}
