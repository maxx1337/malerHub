/**
 * Datenbankzugriff der Anmeldeschicht (Better Auth, ADR 0014).
 *
 * Better Auth arbeitet vor der Anmeldung, also ohne Mandanten-Kontext. Jeder
 * Zugriff läuft deshalb in einer eigenen Transaktion mit der Rolle
 * `auth_service`, die nur Anmelde-Tabellen und wenige Spalten von
 * `users`/`tenants` sieht. Nur für `@malerhub/auth` und die Auth-Einbindung der App.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { sql } from "drizzle-orm";
import { connectPostgres } from "./client";
import { type ImportDatabase, toImportDatabase } from "./import-db";
import { type JobsDatabase, toJobsDatabase } from "./jobs-db";
import { type OperatorDatabase, toOperatorDatabase } from "./operator-db";
import { type AppDatabase, toAppDatabase } from "./tenant";
import type { AnyDatabase, TenantTx } from "./types";

export type { TenantTx as AuthTx } from "./types";

export interface AuthDatabase {
  /** Führt `fn` in einer Transaktion als Rolle `auth_service` aus. */
  withAuthService<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T>;
}

/** Laufende auth_service-Transaktion je Datenbank (für verschachtelte Aufrufe). */
const current = new AsyncLocalStorage<{ db: AnyDatabase; tx: TenantTx }>();

/**
 * Better Auth bündelt manche Schritte in einer Transaktion und ruft darin Hooks
 * auf, die selbst wieder auf die Datenbank zugreifen. Verschachtelte Aufrufe
 * nutzen deshalb die laufende Transaktion, statt eine zweite Verbindung zu
 * belegen (sonst Deadlock bei kleinem Pool, z. B. PGlite).
 */
export async function runAsAuthService<T>(db: AnyDatabase, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
  const outer = current.getStore();
  if (outer?.db === db) return fn(outer.tx);
  return db.transaction(async (tx) => {
    // Mandanten-Kontext ausdrücklich leeren: auth_service arbeitet nie „als“ Benutzer.
    await tx.execute(
      sql`select set_config('role', 'auth_service', true),
                 set_config('app.tenant_id', '', true),
                 set_config('app.user_id', '', true),
                 set_config('app.role', '', true)`,
    );
    return current.run({ db, tx: tx as TenantTx }, () => fn(tx as TenantTx));
  });
}

export function toAuthDatabase(db: AnyDatabase): AuthDatabase {
  return { withAuthService: (fn) => runAsAuthService(db, fn) };
}

/** App-, Anmelde-, Import-, Job- und Betreiber-Zugriff über einen gemeinsamen Verbindungspool. */
export function createDatabases(
  url: string,
  opts: { max?: number } = {},
): {
  app: AppDatabase;
  auth: AuthDatabase;
  import: ImportDatabase;
  jobs: JobsDatabase;
  operator: OperatorDatabase;
} {
  const { db, close } = connectPostgres(url, opts);
  return {
    app: toAppDatabase(db, close),
    auth: toAuthDatabase(db),
    import: toImportDatabase(db),
    jobs: toJobsDatabase(db),
    operator: toOperatorDatabase(db),
  };
}
