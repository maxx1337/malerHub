import "server-only";
import { type AppDatabase, createAppDatabase } from "@malerhub/db";
import { serverEnv } from "./env";

/**
 * Einzige DB-Instanz der App. Zugriff nur über `db().withTenant(ctx, fn)`.
 * Roher Zugriff ist per Biome-Regel verboten (siehe biome.json).
 */
const globalForDb = globalThis as unknown as { __malerhubDb?: AppDatabase };

export function db(): AppDatabase {
  if (!globalForDb.__malerhubDb) {
    const env = serverEnv();
    globalForDb.__malerhubDb = createAppDatabase(env.DATABASE_URL, { max: env.DATABASE_POOL_MAX });
  }
  return globalForDb.__malerhubDb;
}
