/**
 * Datenbankzugriff der Anmeldeschicht (Better Auth, ADR 0013).
 *
 * Better Auth arbeitet vor der Anmeldung, also ohne Mandanten-Kontext. Jeder
 * Zugriff läuft deshalb in einer eigenen Transaktion mit der Rolle
 * `auth_service`, die nur Anmelde-Tabellen und wenige Spalten von
 * `users`/`tenants` sieht. Nur für `@malerhub/auth` und die Auth-Einbindung der App.
 */
import { sql } from "drizzle-orm";
import { connectPostgres } from "./client";
import { type AppDatabase, toAppDatabase } from "./tenant";
import type { AnyDatabase, TenantTx } from "./types";

export type { TenantTx as AuthTx } from "./types";

export interface AuthDatabase {
  /** Führt `fn` in einer Transaktion als Rolle `auth_service` aus. */
  withAuthService<T>(fn: (tx: TenantTx) => Promise<T>): Promise<T>;
}

export async function runAsAuthService<T>(db: AnyDatabase, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    // Mandanten-Kontext ausdrücklich leeren: auth_service arbeitet nie „als“ Benutzer.
    await tx.execute(
      sql`select set_config('role', 'auth_service', true),
                 set_config('app.tenant_id', '', true),
                 set_config('app.user_id', '', true),
                 set_config('app.role', '', true)`,
    );
    return fn(tx as TenantTx);
  });
}

export function toAuthDatabase(db: AnyDatabase): AuthDatabase {
  return { withAuthService: (fn) => runAsAuthService(db, fn) };
}

/** App- und Anmelde-Zugriff über einen gemeinsamen Verbindungspool. */
export function createDatabases(
  url: string,
  opts: { max?: number } = {},
): { app: AppDatabase; auth: AuthDatabase } {
  const { db, close } = connectPostgres(url, opts);
  return { app: toAppDatabase(db, close), auth: toAuthDatabase(db) };
}
