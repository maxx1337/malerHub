/**
 * Datenbankzugriff der Hintergrund-Jobs (pg-boss, ADR 0018).
 *
 * Jobs kennen keinen angemeldeten Benutzer. Jeder Zugriff läuft deshalb in einer eigenen
 * Transaktion mit der Rolle `job_service` und – für fachliche Daten – mit `app.tenant_id` des
 * jeweiligen Betriebs. Danach greifen nur die Policies `to: jobService` (z. B. eigene Spalten-GRANTs,
 * kein Zugriff auf Inhalte, die der Job nicht braucht).
 */
import { and, eq, sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import { tenants } from "./schema";
import type { AnyDatabase, TenantTx } from "./types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface JobsDatabase {
  /** Aktive Betriebe; mit `moduleId` nur die, in denen das Modul eingeschaltet ist (`tenants.settings.modules`). */
  activeTenants(moduleId?: string): Promise<string[]>;
  /** Alle Betriebe, auch gesperrte: für Löschfristen, die unabhängig von Status und Modulen gelten. */
  allTenants(): Promise<string[]>;
  /** Führt `fn` als `job_service` im Betrieb `tenantId` aus. */
  withTenant<T>(tenantId: string, fn: (tx: TenantTx) => Promise<T>): Promise<T>;
}

async function run<T>(db: AnyDatabase, tenantId: string, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
  if (tenantId !== "" && !UUID_RE.test(tenantId)) throw new Error("jobs: ungültige tenantId");
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('role', 'job_service', true),
                 set_config('app.tenant_id', ${tenantId}, true),
                 set_config('app.user_id', '', true),
                 set_config('app.role', '', true)`,
    );
    return fn(tx as TenantTx);
  });
}

export function toJobsDatabase(db: AnyDatabase): JobsDatabase {
  return {
    async activeTenants(moduleId) {
      const rows = await run(db, "", (tx) =>
        tx
          .select({ id: tenants.id })
          .from(tenants)
          .where(
            and(
              eq(tenants.status, "active"),
              moduleId === undefined
                ? undefined
                : sql`${tenants.settings} -> 'modules' @> ${JSON.stringify([moduleId])}::jsonb`,
            ),
          ),
      );
      return rows.map((r) => r.id);
    },
    async allTenants() {
      const rows = await run(db, "", (tx) => tx.select({ id: tenants.id }).from(tenants));
      return rows.map((r) => r.id);
    },
    async withTenant(tenantId, fn) {
      if (!UUID_RE.test(tenantId)) throw new Error("jobs: ungültige tenantId");
      return run(db, tenantId, fn);
    },
  };
}

/**
 * pg-boss-Queue. Verbindet sich mit `-c role=job_queue`: Die Queue-Tabellen liegen im Schema
 * `pgboss` und gehören `job_queue` (Migration 0014); auf App-Tabellen hat diese Rolle keine Rechte.
 * Die Login-Rolle der App braucht dafür `GRANT job_queue TO <login>`.
 */
export function createJobQueue(url: string, opts: { max?: number } = {}): PgBoss {
  return new PgBoss({
    connectionString: url,
    schema: "pgboss",
    createSchema: false,
    options: "-c role=job_queue",
    max: opts.max ?? 2,
  });
}

export type { PgBoss };
