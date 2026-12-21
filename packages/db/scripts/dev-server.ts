/**
 * Lokaler Postgres ohne Docker: PGlite mit Daten in ./.pgdata (Repo-Root),
 * erreichbar über das Postgres-Protokoll. Migriert und seedet beim Start (mit `PGLITE_DEMO=1` zusätzlich
 * Demo-Daten, siehe `src/demo.ts`).
 * Mehrere Verbindungen sind möglich (z. B. App-Pools, pg-boss, `pnpm auth:invite`); der Socket-Server
 * reiht Abfragen ein und hält offene Transaktionen einer Verbindung zusammen, `serializeExtendedProtocol`
 * zusätzlich jede Folge Parse/Bind/Execute bis Sync (sonst mischen sich unbenannte Abfragen).
 * Die App nutzt trotzdem Pool-Größe 1.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { migratePgliteDb, openPglite } from "../src/admin";
import { loadDemo } from "../src/demo";
import { seed } from "../src/seed";
import { localPhotoWriter } from "./demo-storage";
import { serializeExtendedProtocol } from "./socket-db";

const dataDir = process.env.PGLITE_DATA_DIR ?? fileURLToPath(new URL("../../../.pgdata", import.meta.url));
const port = Number(process.env.PGLITE_PORT ?? 54329);

// `memory://` (E2E): Datenbank nur im Speicher, jeder Start beginnt leer.
if (!dataDir.startsWith("memory://")) mkdirSync(dataDir, { recursive: true });
const { pg, db } = await openPglite(dataDir);
await migratePgliteDb(db);
if (process.env.PGLITE_SEED !== "0") await seed(db);
// `pnpm dev --demo`: Demo-Daten zum Durchklicken (idempotent).
if (process.env.PGLITE_DEMO === "1") {
  const summary = await loadDemo(db, { putPhoto: localPhotoWriter() });
  console.log(`Demo-Daten geladen (neu: ${summary.users} Personen, ${summary.reports} Meldungen).`);
}

const server = new PGLiteSocketServer({
  db: serializeExtendedProtocol(pg),
  port,
  host: "127.0.0.1",
  maxConnections: 4,
});
await server.start();
console.log(`PGlite läuft: postgres://postgres:postgres@127.0.0.1:${port}/postgres (Daten: ${dataDir})`);

// Sauber schließen ist Pflicht: ohne pg.close() fehlt in .pgdata der Checkpoint und PGlite startet nicht mehr.
let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  await server.stop();
  await pg.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
// `pnpm dev` (scripts/dev.ts) beendet den Server über das Schließen von stdin. Unter Windows gibt es
// kein SIGTERM an Kindprozesse. Nur auf Anforderung, sonst würde ein Start ohne stdin sofort enden.
if (process.env.PGLITE_STOP_ON_STDIN_END === "1") {
  process.stdin.on("end", shutdown);
  process.stdin.resume();
}
