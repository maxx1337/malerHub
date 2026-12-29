/**
 * Owner-/Admin-Zugriff OHNE Mandanten-Kontext.
 * Nur für Migrationen, Seed, Betriebs-Skripte und Tests. In apps/* verboten.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type SQL, sql } from "drizzle-orm";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { connectPostgres } from "./client";
import { checkMigrationOrder } from "./migration-order";
import * as schema from "./schema";
import type { AnyDatabase } from "./types";

export { connectPostgres } from "./client";
export { MigrationOrderError } from "./migration-order";
export { runWithTenant } from "./tenant";
export type { AnyDatabase } from "./types";

const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

/** Owner-Verbindung für Skripte: MIGRATION_DATABASE_URL, sonst DATABASE_URL. Beendet sonst den Prozess. */
export function requireOwnerUrl(): string {
  const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) {
    console.error("MIGRATION_DATABASE_URL oder DATABASE_URL fehlt.");
    process.exit(1);
  }
  return url;
}

/** postgres-js liefert die Zeilen direkt, PGlite unter `rows`. */
async function rows<T>(db: AnyDatabase, query: SQL): Promise<T[]> {
  const result: unknown = await db.execute(query);
  return (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[];
}

/** Bricht ab, wenn Drizzle eine Migration ohne Meldung überspringen würde. Vor jedem Migrieren. */
async function assertMigrationOrder(db: AnyDatabase): Promise<void> {
  const journal: { entries: { when: number; tag: string }[] } = JSON.parse(
    readFileSync(`${MIGRATIONS_DIR}/meta/_journal.json`, "utf8"),
  );
  const [table] = await rows<{ exists: boolean }>(
    db,
    sql`SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS "exists"`,
  );
  if (!table?.exists) return; // neue Datenbank
  const applied = await rows<{ at: string }>(
    db,
    sql`SELECT created_at::text AS at FROM drizzle.__drizzle_migrations`,
  );
  checkMigrationOrder(
    journal.entries,
    applied.map((row) => Number(row.at)),
  );
}

/** Migrationen gegen echtes Postgres (Owner-Verbindung) ausführen. */
export async function migratePostgresUrl(url: string): Promise<void> {
  const { db, close } = connectPostgres(url, { max: 1 });
  try {
    await assertMigrationOrder(db);
    // biome-ignore lint/suspicious/noExplicitAny: Treiber-spezifischer Typ
    await migratePostgres(db as any, { migrationsFolder: MIGRATIONS_DIR });
  } finally {
    await close();
  }
}

/** PGlite-Instanz öffnen (Speicher oder Verzeichnis) und Drizzle darüberlegen. */
// PGlite wird erst bei Bedarf geladen: das migrate-Image (infra/web/Dockerfile) enthält es nicht.
export async function openPglite(dataDir?: string) {
  const [{ PGlite }, { drizzle: drizzlePglite }] = await Promise.all([
    import("@electric-sql/pglite"),
    import("drizzle-orm/pglite"),
  ]);
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  const db = drizzlePglite(pg, { schema, casing: "snake_case" }) as unknown as AnyDatabase;
  return { pg, db, close: () => pg.close() };
}

export async function migratePgliteDb(db: AnyDatabase): Promise<void> {
  await assertMigrationOrder(db);
  const { migrate: migratePglite } = await import("drizzle-orm/pglite/migrator");
  // biome-ignore lint/suspicious/noExplicitAny: Treiber-spezifischer Typ
  await migratePglite(db as any, { migrationsFolder: MIGRATIONS_DIR });
}
