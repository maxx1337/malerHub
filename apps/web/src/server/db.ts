import "server-only";
import type { AppDatabase } from "@malerhub/db";
import { type AuthDatabase, createDatabases } from "@malerhub/db/auth";
import type { ImportDatabase } from "@malerhub/db/import";
import { createJobQueue, type JobsDatabase, type PgBoss } from "@malerhub/db/jobs";
import { serverEnv } from "./env";

/**
 * Einzige DB-Instanz der App. Zugriff nur über `db().withTenant(ctx, fn)`.
 * Roher Zugriff ist per Biome-Regel verboten (siehe biome.json).
 * `authDb()` ist ausschließlich für die Anmeldeschicht (server/auth.ts).
 */
const globalForDb = globalThis as unknown as {
  __malerhubDb?: { app: AppDatabase; auth: AuthDatabase; import: ImportDatabase; jobs: JobsDatabase };
};

function databases() {
  if (!globalForDb.__malerhubDb) {
    const env = serverEnv();
    globalForDb.__malerhubDb = createDatabases(env.DATABASE_URL, { max: env.DATABASE_POOL_MAX });
  }
  return globalForDb.__malerhubDb;
}

export function db(): AppDatabase {
  return databases().app;
}

/** Nur für server/auth.ts (Rolle auth_service, ohne Mandanten-Kontext). */
export function authDb(): AuthDatabase {
  return databases().auth;
}

/** Nur für server/import-api.ts (Rolle import_service, Mandant aus dem API-Schlüssel). */
export function importDb(): ImportDatabase {
  return databases().import;
}

/** Nur für Hintergrund-Jobs (Rolle job_service, Betrieb je Aufruf). */
export function jobsDb(): JobsDatabase {
  return databases().jobs;
}

export type { JobsDatabase, PgBoss };

/** Neue pg-boss-Instanz (nur `server/jobs.ts`). */
export function newJobQueue(): PgBoss {
  return createJobQueue(serverEnv().DATABASE_URL);
}
