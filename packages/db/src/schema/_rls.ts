import { sql } from "drizzle-orm";
import { pgRole } from "drizzle-orm/pg-core";
import type { GrantablePermission } from "./permissions";
import type { RoleKey } from "./roles";

/**
 * Eingeschränkte Rolle, mit der die App arbeitet (kein Superuser, kein BYPASSRLS).
 * Wird in der Migration `0000_rls_basis` angelegt; Drizzle soll sie nicht verwalten.
 */
export const appUser = pgRole("app_user").existing();

/**
 * Rolle der Anmeldeschicht (Better Auth). Arbeitet vor der Anmeldung, also ohne
 * Mandanten-Kontext, sieht aber nur Anmelde-Tabellen und wenige Spalten von
 * `users`/`tenants`. Kein Superuser, kein BYPASSRLS. Angelegt in Migration 0003.
 * Siehe ADR 0014.
 */
export const authService = pgRole("auth_service").existing();

/**
 * Rolle der Import-API (WinWorker-Sync, ADR 0016). Findet den API-Schlüssel ohne
 * Mandanten-Kontext, arbeitet danach nur im Mandanten des Schlüssels und nur auf
 * Import-Tabellen. Kein Superuser, kein BYPASSRLS. Angelegt in Migration 0009.
 */
export const importService = pgRole("import_service").existing();

/**
 * Rolle der Hintergrund-Jobs (pg-boss, ADR 0018): Erinnerungen, Fotolöschung, Aufräumen.
 * Kein angemeldeter Benutzer; arbeitet je Betrieb mit gesetztem `app.tenant_id` und sieht nur,
 * was Policies `to: jobService` erlauben. Kein Superuser, kein BYPASSRLS. Angelegt in Migration 0014.
 */
export const jobService = pgRole("job_service").existing();

/**
 * Rolle der Betreiber-Oberfläche (ADR 0021). Mandantenübergreifend nur auf Stammdaten-Ebene
 * (Betriebe, Module, Import-Schlüssel, Entra, Admins). Betriebsbezogen immer mit gesetztem
 * `app.tenant_id`; `app.user_id` ist die Betreiber-ID. Keine Fachdaten. Angelegt in Migration 0020.
 */
export const operatorService = pgRole("operator_service").existing();

/** Mandant der aktuellen Transaktion (gesetzt von `withTenant`). */
export const currentTenantId = sql`app_current_tenant_id()`;
/** Benutzer der aktuellen Transaktion (gesetzt von `withTenant`). */
export const currentUserId = sql`app_current_user_id()`;
/** Rolle des Benutzers der aktuellen Transaktion (gesetzt von `withTenant`). */
export const currentRole = sql`app_current_role()`;

/** SQL-Ausdruck: Spalte gehört zum Mandanten der aktuellen Transaktion. */
export const sameTenant = (tenantIdColumn: unknown) => sql`${tenantIdColumn} = ${currentTenantId}`;

/** SQL-Ausdruck: aktuelle Rolle ist eine der genannten. */
export const roleIn = (...roles: readonly RoleKey[]) => {
  // Policies werden als DDL erzeugt, dort sind keine Parameter möglich -> Literale
  // (sicher, da RoleKey nur feste Schlüssel zulässt).
  return sql`${currentRole} in (${sql.raw(roles.map((r) => `'${r}'`).join(", "))})`;
};

/**
 * SQL-Ausdruck: Recht ist für die handelnde Person zusätzlich freigeschaltet (Rolle oder Person,
 * ADR 0031). Nur für Rechte aus `GRANTABLE_PERMISSIONS`; Standard-Rollen weiter über `roleIn`.
 */
export const granted = (permission: GrantablePermission) => {
  // DDL ohne Parameter -> Literal (sicher, da nur feste Schlüssel zulässig).
  return sql`app_has_grant('${sql.raw(permission)}')`;
};

/** SQL-Ausdruck: Standard-Rollen eines Rechts oder freigeschaltet. */
export const permitted = (permission: GrantablePermission, ...roles: readonly RoleKey[]) =>
  sql`(${roleIn(...roles)} or ${granted(permission)})`;
