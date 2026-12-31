import "server-only";
import type { AppDatabase } from "@malerhub/db";
import { type AuthDatabase, createDatabases } from "@malerhub/db/auth";
import type { ImportDatabase } from "@malerhub/db/import";
import { createJobQueue, type JobsDatabase, type PgBoss } from "@malerhub/db/jobs";
import type { OperatorDatabase } from "@malerhub/db/operator";
import { serverEnv } from "./env";

/**
 * Einzige DB-Instanz der App. Zugriff nur über `db().withTenant(ctx, fn)`.
 * Roher Zugriff ist per Biome-Regel verboten (siehe biome.json).
 * `authDb()` ist ausschließlich für die Anmeldeschicht (server/auth.ts).
 */
const globalForDb = globalThis as unknown as {
  __malerhubDb?: ReturnType<typeof createDatabases>;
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

/** Nur für Hintergrund-Jobs und die Anzahlen in server/read-receipts.ts (Rolle job_service, Betrieb je Aufruf). */
export function jobsDb(): JobsDatabase {
  return databases().jobs;
}

/** Nur für server/operator.ts (Provider-Oberfläche, Rolle operator_service, ADR 0021). */
export function operatorDb(): OperatorDatabase {
  return databases().operator;
}

export type { JobsDatabase, OperatorDatabase, PgBoss };

/** Neue pg-boss-Instanz (nur `server/jobs.ts`). */
export function newJobQueue(): PgBoss {
  return createJobQueue(serverEnv().DATABASE_URL);
}
