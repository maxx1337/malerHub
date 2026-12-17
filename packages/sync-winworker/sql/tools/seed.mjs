// Erfundene Testzeilen für alle Tabellen mit Anonymisierungsregeln (keine echten Daten).
// Zeile 1: auffällige Personendaten mit dem Marker "Muellerin", Zeile 2: NULL wo erlaubt, Zeile 3: leere Texte.
import { CLEAR_TABLES } from "./rules.mjs";

export const MARKERS = ["uellerin", "0521", "33602"];

const SAMPLE = {
  NAME: "Muellerin Anna",
  USER: "MUELLERIN-PC",
  ADR: "Muellerinstrasse 5 Bielefeld",
  PLZ: "33602",
  TEL: "0521 987654",
  MAIL: "anna.muellerin@firma.de",
  DATEI: "C:\\Users\\muellerin\\Angebot Muellerin.pdf",
  TEXT: "Bitte Frau Muellerin anrufen, Schluessel beim Nachbarn",
  LEER: "geheim-Muellerin",
};

const lenOf = (t) => {
  const m = /\((\d+|MAX)\)/i.exec(t);
  if (!m) return null;
  return m[1].toUpperCase() === "MAX" ? -1 : Number(m[1]);
};
const q = (s) => `N'${s.replace(/'/g, "''")}'`;

function value(c, art, row, isKey) {
  const type = c.t.toLowerCase();
  const nullHere = art && row === 2 && !c.nn;
  if (/uniqueidentifier/.test(type)) return "NEWID()";
  if (/char|text/.test(type)) {
    let s;
    if (art && (row === 1 || isKey)) s = (isKey ? String(row) : "") + SAMPLE[art];
    else if (nullHere) return "NULL";
    else if (art) s = "";
    else s = `k${row}`;
    const len = lenOf(c.t);
    return q(len && len > 0 ? s.slice(0, len) : s);
  }
  if (nullHere) return "NULL";
  if (/date|time/.test(type)) return `'2020-01-0${row}'`;
  if (/bit/.test(type)) return "1";
  if (/binary|image/.test(type)) return "0x0102";
  if (/numeric|decimal|real|float|money/.test(type)) return `${row}.5`;
  return String(row);
}

/** GO-getrenntes Skript mit je drei Zeilen pro betroffener Tabelle. */
export function buildSeed(model, rules, suffix = "_Standard") {
  const ruleOf = new Map(rules.map((r) => [`${r.modul}.${r.tab}.${r.col}`, r.art]));
  const tables = new Set([
    ...rules.map((r) => `${r.modul}.${r.tab}`),
    ...CLEAR_TABLES.map(([m, t]) => `${m}.${t}`),
  ]);
  const stmts = [];
  for (const key of tables) {
    const [modul, tab] = key.split(".");
    const db = `WinWorker_${modul}${suffix}`;
    const t = model[db]?.tables[tab];
    if (!t) continue;
    const keyCols = new Set([...t.pk, ...t.uniq.flatMap((u) => u.split(",").map((x) => x.trim()))]);
    for (const row of [1, 2, 3]) {
      const cols = t.cols.filter((c) => !/IDENTITY/.test(c.t));
      const names = cols.map((c) => `[${c.n}]`);
      const vals = cols.map((c) => value(c, ruleOf.get(`${modul}.${tab}.${c.n}`), row, keyCols.has(c.n)));
      stmts.push(`USE [${db}];\nINSERT dbo.[${tab}] (${names.join(", ")}) VALUES (${vals.join(", ")});`);
    }
  }
  return `${stmts.join("\nGO\n")}\nGO\n`;
}

/** Zählt in allen Textspalten aller WinWorker-DBs die Zeilen mit einem Marker. */
export const SCAN_SQL = `
IF OBJECT_ID('tempdb..#treffer') IS NOT NULL DROP TABLE #treffer;
CREATE TABLE #treffer (db sysname, tab sysname, col sysname, n int);
DECLARE @db sysname, @s nvarchar(max);
DECLARE d CURSOR LOCAL FOR SELECT name FROM sys.databases WHERE name LIKE N'WinWorker[_]%';
OPEN d; FETCH NEXT FROM d INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @s = N'DECLARE @q nvarchar(max) = N''''; SELECT @q += N''INSERT #treffer SELECT N''''' + @db + N''''', N'''''' + REPLACE(t.name, '''''''', '''''''''''') + N'''''', N'''''' + c.name + N'''''', COUNT(*) FROM ' + QUOTENAME(@db) + N'.dbo.'' + QUOTENAME(t.name) + N'' WHERE ${MARKERS.map((m) => `CAST('' + QUOTENAME(c.name) + N'' AS nvarchar(max)) LIKE N''''%${m}%''''`).join(" OR ")} HAVING COUNT(*) > 0; '' FROM ' + QUOTENAME(@db) + N'.sys.tables t JOIN ' + QUOTENAME(@db) + N'.sys.columns c ON c.object_id = t.object_id JOIN ' + QUOTENAME(@db) + N'.sys.types ty ON ty.user_type_id = c.user_type_id WHERE ty.name IN (N''char'',N''varchar'',N''nchar'',N''nvarchar'',N''text'',N''ntext''); EXEC (@q);';
  EXEC (@s);
  FETCH NEXT FROM d INTO @db;
END;
CLOSE d; DEALLOCATE d;
SELECT db, tab, col, n FROM #treffer ORDER BY db, tab, col;`;
