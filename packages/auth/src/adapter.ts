import { accounts, passkeys, sessions, users, verifications } from "@malerhub/db";
import type { AuthDatabase, AuthTx } from "@malerhub/db/auth";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

/** Tabellen unter den Modellnamen, die in der Better-Auth-Konfiguration stehen. */
export const authSchema = { users, sessions, accounts, verifications, passkeys };

type Adapter = ReturnType<ReturnType<typeof drizzleAdapter>>;

/** Methoden, die nicht auf die Datenbank zugreifen. */
const PASSTHROUGH = new Set(["id", "options", "transaction"]);

/**
 * Drizzle-Adapter von Better Auth, bei dem JEDER Datenbankzugriff in einer eigenen
 * Transaktion mit der Rolle `auth_service` läuft (ADR 0014). So greift RLS auch
 * dann, wenn die Verbindung mehr Rechte hätte (Dev/Test als Superuser).
 */
export function rlsDrizzleAdapter(authDb: AuthDatabase, schema: Record<string, unknown> = authSchema) {
  const forTx = (tx: AuthTx, options: BetterAuthOptions): Adapter =>
    // biome-ignore lint/suspicious/noExplicitAny: Drizzle-Transaktion erfüllt die DB-Schnittstelle des Adapters
    drizzleAdapter(tx as any, { provider: "pg", schema })(options);

  return (options: BetterAuthOptions): Adapter => {
    // Nur für Metadaten (Konfiguration, ID); Abfragen laufen über forTx.
    const base = forTx(null as unknown as AuthTx, options);
    const wrapped: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(base)) {
      if (PASSTHROUGH.has(key) || typeof value !== "function") continue;
      wrapped[key] = (...args: unknown[]) =>
        authDb.withAuthService((tx) => {
          const method = (forTx(tx, options) as unknown as Record<string, (...a: unknown[]) => unknown>)[key];
          return Promise.resolve(method?.(...args));
        });
    }
    wrapped.transaction = <R>(cb: (trx: Adapter) => Promise<R>) =>
      authDb.withAuthService((tx) => cb(forTx(tx, options)));
    return wrapped as unknown as Adapter;
  };
}
