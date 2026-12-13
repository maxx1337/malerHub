/**
 * Owner-/Admin-Zugriff OHNE Mandanten-Kontext.
 * Nur für Migrationen, Seed, Betriebs-Skripte und Tests. In apps/* verboten.
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { connectPostgres } from "./client";
import { MIGRATIONS_DIR } from "./migrate";
import * as schema from "./schema";
import type { AnyDatabase } from "./types";

export { connectPostgres } from "./client";
export { MIGRATIONS_DIR } from "./migrate";
export { runWithTenant, toAppDatabase } from "./tenant";
export type { AnyDatabase } from "./types";

/** Migrationen gegen echtes Postgres (Owner-Verbindung) ausführen. */
export async function migratePostgresUrl(url: string): Promise<void> {
  const { db, close } = connectPostgres(url, { max: 1 });
  try {
    // biome-ignore lint/suspicious/noExplicitAny: Treiber-spezifischer Typ
    await migratePostgres(db as any, { migrationsFolder: MIGRATIONS_DIR });
  } finally {
    await close();
  }
}

/** PGlite-Instanz öffnen (Speicher oder Verzeichnis) und Drizzle darüberlegen. */
export async function openPglite(dataDir?: string) {
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  const db = drizzlePglite(pg, { schema, casing: "snake_case" }) as unknown as AnyDatabase;
  return { pg, db, close: () => pg.close() };
}

export async function migratePgliteDb(db: AnyDatabase): Promise<void> {
  // biome-ignore lint/suspicious/noExplicitAny: Treiber-spezifischer Typ
  await migratePglite(db as any, { migrationsFolder: MIGRATIONS_DIR });
}
