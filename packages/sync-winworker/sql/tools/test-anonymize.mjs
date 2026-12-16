// Testet anonymisieren-testkopie.sql an einem nachgebauten Schema mit erfundenen Daten.
// ACHTUNG: legt alle WinWorker_*-DBs auf dem Zielserver neu an (DROP). Nur gegen einen leeren Test-Container,
// nie gegen den Testserver mit eingespielten Backups (wird erkannt und abgelehnt).
// Aufruf: MSSQL_PORT=… MSSQL_PASSWORD=… ANON_TEST_SERVER=<@@SERVERNAME> node test-anonymize.mjs <ddl-ordner>
import { buildAnonymizeScript } from "./build-anonymize.mjs";
import { ddlToBatches } from "./ddl.mjs";
import { connect, runSql } from "./mssql-run.mjs";
import { buildSeed, SCAN_SQL } from "./seed.mjs";

const ddlDir = process.argv[2];
if (!ddlDir) throw new Error("Aufruf: node test-anonymize.mjs <ddl-ordner>");

const fail = (msg) => {
  console.error(`FEHLGESCHLAGEN: ${msg}`);
  process.exit(1);
};
const pool = await connect();
const one = async (text) => (await runSql(pool, text)).rows[0]?.[0] ?? {};

// Schutz: richtiger Server, keine eingespielten Backups.
const { server } = await one("SELECT @@SERVERNAME AS server");
if (!process.env.ANON_TEST_SERVER || server !== process.env.ANON_TEST_SERVER)
  fail(`ANON_TEST_SERVER muss @@SERVERNAME des Test-Containers sein (ist: ${server}).`);
if (server === "winworker-test") fail("winworker-test ist der Server mit eingespielten Backups. Abbruch.");
const { restored } = await one(
  "SELECT COUNT(*) AS restored FROM msdb.dbo.restorehistory WHERE destination_database_name LIKE N'WinWorker[_]%'",
);
if (restored > 0) fail("Auf diesem Server wurden WinWorker-Backups eingespielt. Abbruch, nichts gelöscht.");

const { sql: anonymize, model, rules, tables } = buildAnonymizeScript(ddlDir);
console.log(`Regeln: ${rules.length} Spalten in ${tables} Tabellen`);

const step = async (name, text) => {
  const r = await runSql(pool, text);
  if (r.errors.length) fail(`${name}: ${r.errors.slice(0, 3).join(" | ")}`);
  console.log(`ok: ${name}`);
  return r;
};
await step("Schema aus DDL anlegen", ddlToBatches(ddlDir));
await step("Testdaten einspielen", buildSeed(model, rules));

const before = (await step("Scan vorher", SCAN_SQL)).rows.at(-1);
if (before.length === 0) fail("Scan findet vorher keine Marker (Scan defekt?).");
console.log(`  Marker vorher in ${before.length} Spalten`);

const configured = (s, apply) =>
  s
    .replace(
      /DECLARE @testServer {3}sysname {7}= N'[^']*';/,
      `DECLARE @testServer   sysname       = N'${server}';`,
    )
    .replace("DECLARE @apply        bit           = 0;", `DECLARE @apply        bit           = ${apply};`)
    .replace(
      "DECLARE @bestaetigung nvarchar(100) = N'';",
      "DECLARE @bestaetigung nvarchar(100) = N'TESTKOPIE ANONYMISIEREN';",
    );

// Schutzabbrüche.
const wrong = await runSql(pool, anonymize.replace(/N'winworker-test'/, "N'falscher-server'"));
if (!wrong.errors.some((e) => e.startsWith("50001"))) fail("falscher Server wurde nicht abgelehnt");
const noConfirm = await runSql(pool, configured(anonymize, 1).replace("N'TESTKOPIE ANONYMISIEREN';", "N'';"));
if (!noConfirm.errors.some((e) => e.startsWith("50003"))) fail("fehlende Bestätigung wurde nicht abgelehnt");
console.log("ok: Schutzabbrüche");

const dry = await step("Trockenlauf", configured(anonymize, 0));
const afterDry = (await step("Scan nach Trockenlauf", SCAN_SQL)).rows.at(-1);
if (afterDry.length !== before.length) fail("Trockenlauf hat Daten verändert");
if (dry.messages.some((m) => m.startsWith("übersprungen"))) fail("Regeln ohne Spalte im eigenen Schema");

const run = await step("Anonymisieren", configured(anonymize, 1));
const okTables = run.messages.filter((m) => m.startsWith("OK [")).length;
if (okTables !== tables) fail(`nur ${okTables} von ${tables} Tabellen geändert`);
const after = (await step("Scan nachher", SCAN_SQL)).rows.at(-1);
if (after.length) fail(`Marker übrig: ${after.map((r) => `${r.db}.${r.tab}.${r.col}`).join(", ")}`);

await step("Zweiter Lauf", configured(anonymize, 1));
await pool.close();
console.log("BESTANDEN");
