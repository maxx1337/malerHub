import { sql } from "drizzle-orm";
import { pgRole } from "drizzle-orm/pg-core";

/**
 * Eingeschränkte Rolle, mit der die App arbeitet (kein Superuser, kein BYPASSRLS).
 * Wird in der Migration `0000_rls_basis` angelegt; Drizzle soll sie nicht verwalten.
 */
export const appUser = pgRole("app_user").existing();

/** Mandant der aktuellen Transaktion (gesetzt von `withTenant`). */
export const currentTenantId = sql`app_current_tenant_id()`;
/** Benutzer der aktuellen Transaktion (gesetzt von `withTenant`). */
export const currentUserId = sql`app_current_user_id()`;
/** Rolle des Benutzers der aktuellen Transaktion (gesetzt von `withTenant`). */
export const currentRole = sql`app_current_role()`;

/** SQL-Ausdruck: aktuelle Rolle ist eine der genannten. */
export const roleIn = (...roles: readonly string[]) => {
  for (const r of roles) {
    if (!/^[a-z_]+$/.test(r)) throw new Error(`Ungültiger Rollen-Schlüssel: ${r}`);
  }
  // Policies werden als DDL erzeugt, dort sind keine Parameter möglich -> Literale.
  return sql`${currentRole} in (${sql.raw(roles.map((r) => `'${r}'`).join(", "))})`;
};
