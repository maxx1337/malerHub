import { sql } from "drizzle-orm";
import { boolean, index, pgPolicy, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import {
  appUser,
  authService,
  currentTenantId,
  currentUserId,
  granted,
  jobService,
  operatorService,
  roleIn,
} from "./_rls";
import { roles } from "./roles";
import { tenants } from "./tenants";

/**
 * Mitarbeitende eines Betriebs. Bewusst minimal (Datensparsamkeit).
 * Zugleich das Benutzer-Modell von Better Auth (ADR 0014): Anmeldedaten liegen
 * in `sessions`, `passkeys`, `accounts`.
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    roleKey: text("role_key")
      .notNull()
      .references(() => roles.key),
    displayName: text("display_name").notNull(),
    email: text("email"),
    /** Von Better Auth erwartet (z. B. für Entra/Magic Link). */
    emailVerified: boolean("email_verified").notNull().default(false),
    status: text("status", { enum: ["active", "disabled"] })
      .notNull()
      .default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("users_tenant_idx").on(t.tenantId),
    // E-Mail eindeutig pro Mandant, ohne Groß-/Kleinschreibung.
    uniqueIndex("users_tenant_email_lower_uq").on(t.tenantId, sql`lower(${t.email})`),
    // Büro, Geschäftsführung, Admin sehen alle im Betrieb; Worker nur sich selbst. Wer Meldungen, die
    // Führerscheinkontrolle oder Unterweisungen freigeschaltet hat (ADR 0031), braucht die Namen dazu.
    pgPolicy("users_select", {
      for: "select",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin", "office", "management")} or ${t.id} = ${currentUserId} or ${granted("reports.view")} or ${granted("license.view")} or ${granted("training.view")})`,
    }),
    // Büro darf Mitarbeitende anlegen/ändern, aber niemanden zum Admin machen.
    pgPolicy("users_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin")} or (${roleIn("office")} and ${t.roleKey} <> 'admin'))`,
    }),
    pgPolicy("users_update", {
      for: "update",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin")} or (${roleIn("office")} and ${t.roleKey} <> 'admin'))`,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and (${roleIn("admin")} or ${t.roleKey} <> 'admin')`,
    }),
    pgPolicy("users_delete", {
      for: "delete",
      to: appUser,
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
    // Anmeldeschicht: Benutzer zur Sitzung/zum Passkey finden (mandantenübergreifend, vor der Anmeldung).
    // Schreiben nur email_verified/updated_at (GRANT in Migration 0003), kein Anlegen/Löschen.
    pgPolicy("users_select_auth_service", { for: "select", to: authService, using: sql`true` }),
    pgPolicy("users_update_auth_service", {
      for: "update",
      to: authService,
      using: sql`true`,
      withCheck: sql`true`,
    }),
    // Job-Dienst: Status und E-Mail (nur zuständige Person für Eskalationen) im Betrieb, GRANT nur auf diese Spalten.
    pgPolicy("users_select_job", {
      for: "select",
      to: jobService,
      using: sql`${t.tenantId} = ${currentTenantId}`,
    }),
    // Betreiber-Oberfläche: im gewählten Betrieb NUR Admins sehen und anlegen (ADR 0021).
    pgPolicy("users_select_operator", {
      for: "select",
      to: operatorService,
      using: sql`${t.tenantId} = ${currentTenantId} and ${t.roleKey} = 'admin'`,
    }),
    pgPolicy("users_insert_operator", {
      for: "insert",
      to: operatorService,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and ${t.roleKey} = 'admin'`,
    }),
  ],
).enableRLS();
