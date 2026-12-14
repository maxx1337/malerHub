/**
 * Lokaler Postgres ohne Docker: PGlite mit Daten in ./.pgdata (Repo-Root),
 * erreichbar über das Postgres-Protokoll. Migriert und seedet beim Start.
 * Mehrere Verbindungen sind möglich (z. B. App + `pnpm auth:invite`); der Socket-Server
 * reiht Abfragen ein und hält offene Transaktionen einer Verbindung zusammen.
 * Die App nutzt trotzdem Pool-Größe 1.
 */
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { migratePgliteDb, openPglite } from "../src/admin";
import { seed } from "../src/seed";

const dataDir = process.env.PGLITE_DATA_DIR ?? fileURLToPath(new URL("../../../.pgdata", import.meta.url));
const port = Number(process.env.PGLITE_PORT ?? 54329);

mkdirSync(dataDir, { recursive: true });
const { pg, db } = await openPglite(dataDir);
await migratePgliteDb(db);
if (process.env.PGLITE_SEED !== "0") await seed(db);

const server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1", maxConnections: 4 });
await server.start();
console.log(`PGlite läuft: postgres://postgres:postgres@127.0.0.1:${port}/postgres (Daten: ${dataDir})`);

const shutdown = async () => {
  await server.stop();
  await pg.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
