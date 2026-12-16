// Baut ../anonymisieren-testkopie.sql aus Vorlage + Regeln + DDL-Exporten.
// Aufruf: node build-anonymize.mjs <ddl-ordner>
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDdlDir } from "./ddl.mjs";
import { buildRules, CLEAR_TABLES, rulesToSqlValues } from "./rules.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const OUTPUT = join(here, "..", "anonymisieren-testkopie.sql");

export function buildAnonymizeScript(ddlDir) {
  const model = parseDdlDir(ddlDir);
  const rules = buildRules(model);
  const tables = new Set(rules.map((r) => `${r.modul}.${r.tab}`)).size;
  const sql = readFileSync(join(here, "anonymize-template.sql"), "utf8")
    .replace("/*ANZAHL*/", `${rules.length} Spalten in ${tables} Tabellen`)
    .replace("/*REGELN*/", rulesToSqlValues(rules))
    .replace("/*LEEREN*/", CLEAR_TABLES.map(([m, t]) => `  (N'${m}', N'${t}')`).join(",\n"));
  // BOM, damit SSMS die Umlaute in Tabellennamen (z. B. Bücher) sicher als UTF-8 liest.
  return { sql: `﻿${sql}`, model, rules, tables };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ddlDir = process.argv[2];
  if (!ddlDir) throw new Error("Aufruf: node build-anonymize.mjs <ddl-ordner>");
  const { sql, rules, tables } = buildAnonymizeScript(ddlDir);
  writeFileSync(OUTPUT, sql);
  console.log(`geschrieben: ${OUTPUT} (${rules.length} Spalten in ${tables} Tabellen)`);
}
