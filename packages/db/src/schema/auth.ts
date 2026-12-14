import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUser, authService, currentTenantId, currentUserId, jobService, roleIn } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/*
 * Tabellen der Anmeldeschicht (Better Auth, ADR 0014).
 * Lesen/Schreiben vor der Anmeldung nur über die Rolle `auth_service`.
 * `tenant_id` setzt ein Trigger aus `users.tenant_id` (Migration 0003), damit
 * die App (app_user) eigene Sitzungen/Passkeys mandantensicher sehen kann.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/** Eigene Zeile, oder Admin/Büro im Betrieb – Büro aber nie für Personen mit Admin-Rolle. */
const ownOrManagedBy = (tenantId: AnyPgColumn, userId: AnyPgColumn) =>
  sql`${tenantId} = ${currentTenantId} and (${userId} = ${currentUserId} or ${roleIn("admin")} or (${roleIn("office")} and exists (
      select 1 from users u where u.id = ${userId} and u.tenant_id = ${currentTenantId} and u.role_key <> 'admin')))`;

/** Volle Rechte der Anmeldeschicht auf ihre eigenen Tabellen (Zeilenfilter: keiner). */
const authServiceAll = (name: string) =>
  pgPolicy(`${name}_auth_service`, { for: "all", to: authService, using: sql`true`, withCheck: sql`true` });

/** Angemeldete Sitzungen. IP-Adresse und Browserkennung werden bewusst nicht gespeichert (immer NULL). */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Von Better Auth erwartet; bleibt aus Datenschutzgründen leer. */
    ipAddress: text("ip_address"),
    /** Von Better Auth erwartet; bleibt aus Datenschutzgründen leer. */
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (t) => [
    index("sessions_user_idx").on(t.userId),
    index("sessions_tenant_idx").on(t.tenantId),
    authServiceAll("sessions"),
    // Eigene Sitzungen; Admin/Büro zusätzlich die der Mitarbeitenden, um sie zu beenden (Handy verloren).
    // Zeitstempel sind für die App nicht lesbar (GRANT nur id/tenant_id/user_id): keine Login-Auswertung.
    pgPolicy("sessions_select", { for: "select", to: appUser, using: ownOrManagedBy(t.tenantId, t.userId) }),
    pgPolicy("sessions_delete", { for: "delete", to: appUser, using: ownOrManagedBy(t.tenantId, t.userId) }),
    // Aufräum-Job: nur abgelaufene Sitzungen im Betrieb sehen (nötig für DELETE … WHERE) und löschen.
    ...(["select", "delete"] as const).map((op) =>
      pgPolicy(`sessions_${op}_expired_job`, {
        for: op,
        to: jobService,
        using: sql`${t.tenantId} = ${currentTenantId} and ${t.expiresAt} < now()`,
      }),
    ),
  ],
).enableRLS();

/** Verknüpfte Anmeldedienste (z. B. Microsoft Entra). Tokens nur verschlüsselt (Better Auth). */
export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    /** Kein Passwort-Login; Spalte nur, weil Better Auth sie erwartet. */
    password: text("password"),
    ...timestamps,
  },
  (t) => [
    index("accounts_user_idx").on(t.userId),
    uniqueIndex("accounts_provider_account_uq").on(t.providerId, t.accountId),
    authServiceAll("accounts"),
    pgPolicy("accounts_select_own", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${t.userId} = ${currentUserId}`,
    }),
    pgPolicy("accounts_select_managed", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin", "office")}`,
    }),
    // Verknüpfung lösen (z. B. „Zugang zurücksetzen“): wie bei Passkeys.
    pgPolicy("accounts_delete", { for: "delete", to: appUser, using: ownOrManagedBy(t.tenantId, t.userId) }),
  ],
).enableRLS();

/** Kurzlebige Prüfwerte (z. B. WebAuthn-Challenges). Kein Mandantenbezug, nur für `auth_service`. */
export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier), authServiceAll("verifications")],
).enableRLS();

/** Passkeys (WebAuthn). Nur öffentlicher Schlüssel, kein Geheimnis. */
export const passkeys = pgTable(
  "passkeys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    credentialID: text("credential_id").notNull().unique(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("passkeys_user_idx").on(t.userId),
    authServiceAll("passkeys"),
    // Eigene Passkeys; Admin/Büro sehen, ob jemand eine Anmeldung eingerichtet hat.
    pgPolicy("passkeys_select", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and (${t.userId} = ${currentUserId} or ${roleIn("admin", "office")})`,
    }),
    pgPolicy("passkeys_delete", { for: "delete", to: appUser, using: ownOrManagedBy(t.tenantId, t.userId) }),
  ],
).enableRLS();
