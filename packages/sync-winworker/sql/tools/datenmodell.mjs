// Erzeugt den automatischen Teil von docs/winworker-datenmodell.md: Datenbanken, Tabellen, Zeilenzahlen,
// Schlüssel und die Prüfung der Beziehungen aus beziehungen.mjs (Trefferquote gegen die Daten).
//
// Liest NUR Metadaten und Zählungen, nie Inhalte. Läuft nur mit einem Lese-Login (bricht als sysadmin ab).
//
//   MSSQL_PORT=14340 MSSQL_USER=malerHub-sync MSSQL_PASSWORD=… node datenmodell.mjs [--mandant Standard] [--nur-pruefen]
//
// --nur-pruefen: Ergebnis nur ausgeben, Doku nicht schreiben.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BEZIEHUNGEN } from "./beziehungen.mjs";
import { connect } from "./mssql-run.mjs";

const DOC = fileURLToPath(new URL("../../../../docs/winworker-datenmodell.md", import.meta.url));
const START = "<!-- datenmodell:start -->";
const END = "<!-- datenmodell:end -->";

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const mandant = argValue("--mandant", "Standard");
const nurPruefen = args.includes("--nur-pruefen");
// Mandantennamen vergibt der Betrieb (erster: Standard, weitere z. B. Zweitmandant).
if (!/^[\p{L}\p{N}_-]+$/u.test(mandant)) throw new Error("Ungültiger Mandant.");

const q = (name) => `[${name.replace(/]/g, "]]")}]`;
const dbName = (modul) => `WinWorker_${modul}_${mandant}`;
const fmt = (n) => (n === null || n === undefined ? "–" : Number(n).toLocaleString("de-DE"));
const cell = (s) => String(s).replace(/\|/g, "\\|");

const pool = await connect();
const run = async (sql) => (await pool.request().query(sql)).recordset;

const [{ sysadmin }] = await run("SELECT IS_SRVROLEMEMBER('sysadmin') AS sysadmin");
if (sysadmin === 1) {
  await pool.close();
  throw new Error("Nur mit Lese-Login ausführen (nicht als sysadmin/sa).");
}

// --- Datenbanken und Tabellen -------------------------------------------------------------------
const dbs = (
  await run(
    `SELECT name FROM sys.databases WHERE name LIKE N'WinWorker[_]%[_]${mandant}' AND HAS_DBACCESS(name) = 1 ORDER BY name`,
  )
).map((r) => r.name);
if (dbs.length === 0) throw new Error(`Keine lesbaren WinWorker-DBs für Mandant ${mandant}.`);

/** modul -> { version, tabellen: Map<tabelle, { zeilen, spalten: Map<name, typ>, schluessel: string[] }> } */
const model = new Map();
for (const db of dbs) {
  const modul = db.slice("WinWorker_".length, -(mandant.length + 1));
  const tabellen = new Map();
  for (const r of await run(`
    SELECT t.name AS t, SUM(p.rows) AS zeilen
    FROM ${q(db)}.sys.tables AS t
    JOIN ${q(db)}.sys.partitions AS p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
    WHERE t.is_ms_shipped = 0 AND t.name <> N'dtproperties'
    GROUP BY t.name`)) {
    tabellen.set(r.t, { zeilen: Number(r.zeilen), spalten: new Map(), schluessel: [] });
  }
  for (const r of await run(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS d FROM ${q(db)}.INFORMATION_SCHEMA.COLUMNS ORDER BY ORDINAL_POSITION`,
  )) {
    tabellen.get(r.t)?.spalten.set(r.c, r.d);
  }
  for (const r of await run(`
    SELECT k.TABLE_NAME AS t, k.COLUMN_NAME AS c
    FROM ${q(db)}.INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS tc
    JOIN ${q(db)}.INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS k
      ON k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME AND k.TABLE_NAME = tc.TABLE_NAME
    WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY' ORDER BY k.ORDINAL_POSITION`)) {
    tabellen.get(r.t)?.schluessel.push(r.c);
  }
  // Programmobjekte, auch als System-Objekt markierte (WinWorker-DBs enthalten alte dt_*-Prozeduren).
  const objekte = { P: 0, dt: 0, V: 0, FN: 0, TR: 0 };
  for (const r of await run(`
    SELECT o.type AS typ, CASE WHEN o.name LIKE N'dt[_]%' THEN 1 ELSE 0 END AS dt, COUNT(*) AS n
    FROM ${q(db)}.sys.objects AS o JOIN ${q(db)}.sys.schemas AS s ON s.schema_id = o.schema_id
    WHERE s.name <> N'sys' AND o.type IN ('P', 'V', 'FN', 'IF', 'TF', 'TR')
    GROUP BY o.type, CASE WHEN o.name LIKE N'dt[_]%' THEN 1 ELSE 0 END`)) {
    const typ = r.typ.trim();
    const key = typ === "IF" || typ === "TF" ? "FN" : typ;
    objekte[key] += r.n;
    if (typ === "P" && r.dt === 1) objekte.dt += r.n;
  }
  let version = null;
  if (tabellen.has("Versionskontrolle")) {
    try {
      version =
        (await run(`SELECT TOP 1 Versionsnummer AS v FROM ${q(db)}.dbo.Versionskontrolle`))[0]?.v ?? null;
    } catch {
      version = null;
    }
  }
  model.set(modul, { version, tabellen, objekte });
}

// --- Beziehungen prüfen ---------------------------------------------------------------------------
const pruefungen = [];
for (const b of BEZIEHUNGEN) {
  const [zModul, zTab, zSpalte] = b.ziel.split(".");
  const ziel = model.get(zModul)?.tabellen.get(zTab);
  for (const [modul, { tabellen }] of model) {
    for (const [tab, t] of tabellen) {
      const quelle = `${modul}.${tab}`;
      if (b.nur && !b.nur.includes(quelle)) continue;
      if (b.ausser?.includes(quelle)) continue;
      for (const spalte of b.spalten) {
        const typ = t.spalten.get(spalte);
        if (!typ) continue;
        if (quelle === `${zModul}.${zTab}` && spalte === zSpalte) continue;
        const eintrag = {
          quelle: `${quelle}.${spalte}`,
          ziel: b.ziel,
          notiz: b.notiz ?? "",
          zeilen: t.zeilen,
        };
        if (!ziel?.spalten.has(zSpalte)) {
          pruefungen.push({ ...eintrag, fehler: "Ziel fehlt" });
          continue;
        }
        const leer = typ === "uniqueidentifier" ? "'00000000-0000-0000-0000-000000000000'" : "0";
        try {
          const [r] = await run(`
            SELECT COUNT(*) AS gesetzt, COUNT(DISTINCT s.${q(spalte)}) AS verschieden, COUNT(z.k) AS treffer
            FROM ${q(dbName(modul))}.dbo.${q(tab)} AS s
            LEFT JOIN (SELECT DISTINCT ${q(zSpalte)} AS k FROM ${q(dbName(zModul))}.dbo.${q(zTab)}) AS z ON z.k = s.${q(spalte)}
            WHERE s.${q(spalte)} IS NOT NULL AND s.${q(spalte)} <> ${leer}`);
          pruefungen.push({ ...eintrag, ...r });
        } catch (e) {
          pruefungen.push({ ...eintrag, fehler: `SQL-Fehler ${e.number ?? "?"}` });
        }
      }
    }
  }
}
await pool.close();

// --- Markdown -------------------------------------------------------------------------------------
const heute = new Date().toISOString().slice(0, 10);
const out = [];
out.push(
  `_Erzeugt am ${heute} mit \`packages/sync-winworker/sql/tools/datenmodell.mjs\` (Mandant \`${mandant}\`). Nicht von Hand ändern._`,
  "",
);

out.push("### Datenbanken", "");
out.push(
  "| Modul | DB-Version | Tabellen | davon mit Daten | Zeilen | Prozeduren (davon dt_*) | Sichten | Funktionen | Trigger |",
  "|---|--:|--:|--:|--:|--:|--:|--:|--:|",
);
for (const [modul, { version, tabellen, objekte: o }] of model) {
  const ts = [...tabellen.values()];
  out.push(
    `| ${modul} | ${version ?? "–"} | ${ts.length} | ${ts.filter((t) => t.zeilen > 0).length} | ${fmt(ts.reduce((s, t) => s + t.zeilen, 0))} | ${o.P} (${o.dt}) | ${o.V} | ${o.FN} | ${o.TR} |`,
  );
}
out.push(
  "",
  "`dt_*` = Hilfsprozeduren alter SQL-Server-Werkzeuge (Datenbankdiagramme, Quellcodeverwaltung), keine WinWorker-Fachlogik.",
  "",
);

out.push("### Beziehungen (geprüft)", "");
out.push(
  "Gesetzt = Zeilen mit Wert ≠ 0/leer. Treffer = davon im Ziel gefunden. Sortiert nach Ziel, dann Trefferquote; „–“ = nie gesetzt.",
  "",
);
out.push("| Quelle | → Ziel | gesetzt | verschieden | Treffer | Hinweis |", "|---|---|--:|--:|--:|---|");
const quote = (p) => (p.fehler ? -2 : p.gesetzt > 0 ? p.treffer / p.gesetzt : -1);
for (const p of [...pruefungen].sort(
  (a, b) => a.ziel.localeCompare(b.ziel) || quote(b) - quote(a) || a.quelle.localeCompare(b.quelle),
)) {
  const treffer = p.fehler
    ? p.fehler
    : p.gesetzt > 0
      ? `${Math.round((100 * p.treffer) / p.gesetzt)} %`
      : "–";
  out.push(
    `| \`${cell(p.quelle)}\` | \`${cell(p.ziel)}\` | ${fmt(p.gesetzt)} | ${fmt(p.verschieden)} | ${treffer} | ${cell(p.notiz)} |`,
  );
}
out.push("");

out.push("### Tabellen", "");
out.push("Je Modul die Tabellen mit Daten (Zeilen, Spalten, Primärschlüssel), danach die leeren.", "");
for (const [modul, { tabellen }] of model) {
  const voll = [...tabellen].filter(([, t]) => t.zeilen > 0).sort(([a], [b]) => a.localeCompare(b));
  const leer = [...tabellen]
    .filter(([, t]) => t.zeilen === 0)
    .map(([n]) => n)
    .sort();
  out.push(`#### ${modul}`, "");
  if (voll.length) {
    out.push("| Tabelle | Zeilen | Spalten | Schlüssel |", "|---|--:|--:|---|");
    for (const [n, t] of voll)
      out.push(
        `| ${cell(n)} | ${fmt(t.zeilen)} | ${t.spalten.size} | ${cell(t.schluessel.join(", ") || "–")} |`,
      );
    out.push("");
  }
  if (leer.length) out.push(`Leer: ${leer.map(cell).join(", ")}`, "");
}

const block = out.join("\n");
const schwach = pruefungen.filter((p) => !p.fehler && p.gesetzt > 0 && p.treffer / p.gesetzt < 0.9);
console.log(
  `${model.size} DBs, ${[...model.values()].reduce((s, m) => s + m.tabellen.size, 0)} Tabellen, ${pruefungen.length} Beziehungen geprüft, ` +
    `${schwach.length} unter 90 %, ${pruefungen.filter((p) => p.fehler).length} mit Fehler.`,
);
for (const p of schwach) console.log(`  unter 90 %: ${p.quelle} → ${p.ziel} (${p.treffer}/${p.gesetzt})`);
for (const p of pruefungen.filter((p) => p.fehler))
  console.log(`  Fehler: ${p.quelle} → ${p.ziel}: ${p.fehler}`);

if (!nurPruefen) {
  const doc = readFileSync(DOC, "utf8");
  const a = doc.indexOf(START);
  const e = doc.indexOf(END);
  if (a < 0 || e < a) throw new Error(`Marker ${START} / ${END} fehlen in ${DOC}.`);
  writeFileSync(DOC, `${doc.slice(0, a + START.length)}\n\n${block}\n${doc.slice(e)}`);
  console.log(`Geschrieben: ${DOC}`);
}
