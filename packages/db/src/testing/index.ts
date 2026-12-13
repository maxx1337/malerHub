/**
 * Test-Helfer: frische Datenbank pro Testdatei mit echten Migrationen + Seed.
 *
 * Standard: PGlite im Speicher.
 * Mit TEST_DATABASE_URL (echtes Postgres, z. B. CI-Service): pro Aufruf eine
 * eigene Datenbank anlegen, migrieren, seeden und am Ende wieder löschen.
 */
import { randomBytes } from "node:crypto";
import type { SQL } from "drizzle-orm";
import postgres from "postgres";
import { connectPostgres, migratePgliteDb, migratePostgresUrl, openPglite } from "../admin";
import { seed } from "../seed";
import { type AppDatabase, toAppDatabase } from "../tenant";
import type { AnyDatabase } from "../types";

export { SEED, type SeedUserKey, seedContext } from "../seed";

export interface TestDatabase {
  /** Owner-Zugriff ohne RLS-Kontext (nur für Arrange/Assert in Tests). */
  owner: AnyDatabase;
  /** App-Zugriff, nur über withTenant. */
  app: AppDatabase;
  driver: "pglite" | "postgres";
  close(): Promise<void>;
}

export async function createTestDatabase(opts: { seed?: boolean } = {}): Promise<TestDatabase> {
  const doSeed = opts.seed ?? true;
  const baseUrl = process.env.TEST_DATABASE_URL;

  if (!baseUrl) {
    const { db, close } = await openPglite();
    await migratePgliteDb(db);
    if (doSeed) await seed(db);
    return { owner: db, app: toAppDatabase(db, async () => {}), driver: "pglite", close };
  }

  const dbName = `malerhub_test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(baseUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  await migratePostgresUrl(url.toString());
  const { db, close } = connectPostgres(url.toString(), { max: 1 });
  if (doSeed) await seed(db);
  return {
    owner: db,
    app: toAppDatabase(db, async () => {}),
    driver: "postgres",
    async close() {
      await close();
      await admin.unsafe(`drop database if exists ${dbName} with (force)`);
      await admin.end();
    },
  };
}

/** Rohes SQL ausführen und Zeilen treiberunabhängig zurückgeben (PGlite vs. postgres-js). */
export async function queryRows<T>(db: AnyDatabase, query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}
