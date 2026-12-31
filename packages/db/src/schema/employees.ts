import { sql } from "drizzle-orm";
import { boolean, index, pgPolicy, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService, roleIn, sameTenant } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Mitarbeitende aus WinWorker (Schnappschuss, Vertrag v1.1) und die Zuordnung zu App-Konten.
 * Geschrieben wird der Schnappschuss nur vom Übernahme-Job (`job_service`); die Zuordnung setzen
 * Admin und Büro. Zweck: „Meine Baustellen“ für eingeplante Mitarbeitende (ADR 0032). Keine
 * Kontaktdaten, keine Lohn- oder Personaldaten (docs/privacy.md).
 */

const officeAdmin = roleIn("admin", "office");

/** Aktive Mitarbeitende laut WinWorker. Wer im neuen Stand fehlt, wird gelöscht (Datensparsamkeit). */
export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Schlüssel in WinWorker. */
    externalId: text("external_id").notNull(),
    personnelNumber: text("personnel_number"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    active: boolean("active").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("employees_tenant_external_idx").on(t.tenantId, t.externalId),
    // Nur für die Zuordnung im Team (Admin, Büro). Alle anderen sehen die Namen über `users`.
    pgPolicy("employees_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${officeAdmin}`,
    }),
    pgPolicy("employees_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
    pgPolicy("employees_insert_job", { for: "insert", to: jobService, withCheck: sameTenant(t.tenantId) }),
    pgPolicy("employees_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("employees_delete_job", { for: "delete", to: jobService, using: sameTenant(t.tenantId) }),
  ],
).enableRLS();

/**
 * Zuordnung App-Konto zu WinWorker-Mitarbeiter. Eine Person gehört zu höchstens einem Mitarbeiter und
 * umgekehrt. Bewusst kein Fremdschlüssel auf `employees` (Schnappschuss, getrennte Läufe): verknüpft wird
 * über (`tenant_id`, `employee_external_id`). Sehen darf die Zuordnung die Person selbst, setzen nur
 * Admin und Büro (mit Audit-Eintrag in der Service-Funktion, nur IDs).
 */
export const employeeLinks = pgTable(
  "employee_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    employeeExternalId: text("employee_external_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => {
    // Das Konto muss zum selben Betrieb gehören (die Unterabfrage unterliegt der RLS von `users`).
    // Spalten der eigenen Tabelle in der Unterabfrage ausdrücklich qualifizieren (`tenant_id` gibt es auch in `users`).
    const userInTenant = sql`exists (select 1 from users u where u.id = "employee_links"."user_id" and u.tenant_id = "employee_links"."tenant_id")`;
    return [
      uniqueIndex("employee_links_user_uq").on(t.userId),
      uniqueIndex("employee_links_tenant_employee_uq").on(t.tenantId, t.employeeExternalId),
      index("employee_links_tenant_idx").on(t.tenantId),
      pgPolicy("employee_links_select", {
        for: "select",
        to: appUser,
        using: sql`${sameTenant(t.tenantId)} and (${officeAdmin} or ${t.userId} = ${currentUserId})`,
      }),
      // Für den Hinweis „Einsatzplan geändert“: welches Konto gehört zu welchem Mitarbeiter.
      pgPolicy("employee_links_select_job", {
        for: "select",
        to: jobService,
        using: sameTenant(t.tenantId),
      }),
      pgPolicy("employee_links_insert", {
        for: "insert",
        to: appUser,
        withCheck: sql`${t.tenantId} = ${currentTenantId} and ${officeAdmin} and ${userInTenant}`,
      }),
      pgPolicy("employee_links_update", {
        for: "update",
        to: appUser,
        using: sql`${sameTenant(t.tenantId)} and ${officeAdmin}`,
        withCheck: sql`${t.tenantId} = ${currentTenantId} and ${officeAdmin} and ${userInTenant}`,
      }),
      pgPolicy("employee_links_delete", {
        for: "delete",
        to: appUser,
        using: sql`${sameTenant(t.tenantId)} and ${officeAdmin}`,
      }),
    ];
  },
).enableRLS();
