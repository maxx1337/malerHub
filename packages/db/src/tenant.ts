import { sql } from "drizzle-orm";
import { ROLE_KEYS, type RoleKey } from "./schema";
import type { AnyDatabase, TenantTx } from "./types";

/** Kontext einer Anfrage: wer handelt in welchem Betrieb mit welcher Rolle. */
export interface TenantContext {
  tenantId: string;
  userId: string;
  role: RoleKey;
  /**
   * Zusätzlich freigeschaltete Rechte (ADR 0031), nur für die App-Prüfung (`can`). Die Policies
   * rechnen selbst (`app_has_grant`), daher wird das nicht an die Datenbank übergeben.
   */
  grants?: readonly string[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertTenantContext(ctx: TenantContext): void {
  if (!UUID_RE.test(ctx.tenantId)) throw new Error("withTenant: ungültige tenantId");
  if (!UUID_RE.test(ctx.userId)) throw new Error("withTenant: ungültige userId");
  if (!(ROLE_KEYS as readonly string[]).includes(ctx.role)) {
    throw new Error("withTenant: ungültige Rolle");
  }
}

/**
 * Führt `fn` in einer Transaktion aus, in der
 *  - die Rolle auf `app_user` gesetzt ist (wie `SET LOCAL ROLE`; RLS greift,
 *    auch wenn die Verbindung in Dev/Test als Superuser läuft) und
 *  - `app.tenant_id`, `app.user_id`, `app.role` transaktionslokal gesetzt sind.
 *
 * Alle Policies lesen diese Werte. Nach der Transaktion sind sie wieder leer.
 */
export async function runWithTenant<T>(
  db: AnyDatabase,
  ctx: TenantContext,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  assertTenantContext(ctx);
  return db.transaction(async (tx) => {
    // Ein Roundtrip für Rolle und Kontext.
    await tx.execute(
      sql`select set_config('role', 'app_user', true),
                 set_config('app.tenant_id', ${ctx.tenantId}, true),
                 set_config('app.user_id', ${ctx.userId}, true),
                 set_config('app.role', ${ctx.role}, true)`,
    );
    return fn(tx as TenantTx);
  });
}

/** Schnittstelle, die App-Code bekommt. Kein roher DB-Zugriff. */
export interface AppDatabase {
  withTenant<T>(ctx: TenantContext, fn: (tx: TenantTx) => Promise<T>): Promise<T>;
  /** Erreichbarkeit prüfen (`select 1`), liest keine Daten. */
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export function toAppDatabase(db: AnyDatabase, close: () => Promise<void>): AppDatabase {
  return {
    withTenant: (ctx, fn) => runWithTenant(db, ctx, fn),
    async ping() {
      await db.execute(sql`select 1`);
      return true;
    },
    close,
  };
}
