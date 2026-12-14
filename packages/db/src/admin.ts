/**
 * Owner-/Admin-Zugriff OHNE Mandanten-Kontext.
 * Nur für Migrationen, Seed, Betriebs-Skripte und Tests. In apps/* verboten.
 */

import { fileURLToPath } from "node:url";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { connectPostgres } from "./client";
import * as schema from "./schema";
import type { AnyDatabase } from "./types";

export { connectPostgres } from "./client";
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
  const { migrate: migratePglite } = await import("drizzle-orm/pglite/migrator");
  // biome-ignore lint/suspicious/noExplicitAny: Treiber-spezifischer Typ
  await migratePglite(db as any, { migrationsFolder: MIGRATIONS_DIR });
}
