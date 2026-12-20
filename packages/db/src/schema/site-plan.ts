import { sql } from "drizzle-orm";
import {
  date,
  index,
  integer,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService, roleIn, sameTenant } from "./_rls";
import { tenants } from "./tenants";

/**
 * Einteilung, Ansprechpartner, Leistungen und Material je Baustelle aus WinWorker (Vertrag v1.1,
 * ADR 0032). Jede Tabelle ist der zuletzt übernommene Schnappschuss; geschrieben wird nur vom
 * Übernahme-Job (`job_service`). Die Baustelle ist über (`tenant_id`, `site_external_id`) mit `sites`
 * verknüpft, bewusst ohne Fremdschlüssel (getrennte Läufe). Keine Preise, keine Uhrzeiten, keine Stunden.
 */

const office = roleIn("admin", "office", "management");
const worker = roleIn("worker");

/** Eingeteilt heißt: Einteilung beginnt spätestens in so vielen Tagen (und endet nicht vor heute). */
export const ASSIGNED_LOOKAHEAD_DAYS = 7;
/** „Heute“ in deutscher Zeit (Tagesgrenze der Baustelle, nicht der Server-Zeitzone). */
const berlinToday = sql`(now() at time zone 'Europe/Berlin')::date`;

/**
 * Baustelle existiert und ist für die Rolle sichtbar (RLS von `sites`). Die Spalten der äußeren Tabelle
 * stehen qualifiziert, weil `tenant_id` auch in der Unterabfrage vorkommt.
 */
const siteScope = (table: string) =>
  sql.raw(
    `exists (select 1 from sites s where s.tenant_id = "${table}"."tenant_id" and s.external_id = "${table}"."site_external_id")`,
  );

const jobPolicies = (name: string, t: { tenantId: unknown }) => [
  pgPolicy(`${name}_select_job`, { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
  pgPolicy(`${name}_insert_job`, { for: "insert", to: jobService, withCheck: sameTenant(t.tenantId) }),
  pgPolicy(`${name}_update_job`, {
    for: "update",
    to: jobService,
    using: sameTenant(t.tenantId),
    withCheck: sameTenant(t.tenantId),
  }),
  pgPolicy(`${name}_delete_job`, { for: "delete", to: jobService, using: sameTenant(t.tenantId) }),
];

/**
 * Einteilung: wer ist an welchem Tag auf welcher Baustelle. Büro, Geschäftsführung und Admin sehen alles,
 * Baustelle nur die eigene Einteilung (über die Zuordnung in `employee_links`).
 */
export const siteAssignments = pgTable(
  "site_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    siteExternalId: text("site_external_id").notNull(),
    employeeExternalId: text("employee_external_id").notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("site_assignments_tenant_external_idx").on(t.tenantId, t.externalId),
    index("site_assignments_employee_idx").on(t.tenantId, t.employeeExternalId, t.startDate),
    index("site_assignments_site_idx").on(t.tenantId, t.siteExternalId),
    pgPolicy("site_assignments_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${office}`,
    }),
    pgPolicy("site_assignments_select_worker", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${worker} and ${t.employeeExternalId} = (
        select l.employee_external_id from employee_links l
        where l.tenant_id = ${currentTenantId} and l.user_id = ${currentUserId})`,
    }),
    ...jobPolicies("site_assignments", t),
  ],
).enableRLS();

/**
 * Ansprechpartner der Baustelle (nur Name und Telefon). Büro, Geschäftsführung und Admin sehen alle,
 * Baustelle nur für Baustellen, auf denen sie heute oder in den nächsten
 * `ASSIGNED_LOOKAHEAD_DAYS` Tagen eingeplant ist.
 */
export const siteContacts = pgTable(
  "site_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    siteExternalId: text("site_external_id").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("site_contacts_tenant_external_idx").on(t.tenantId, t.externalId),
    index("site_contacts_site_idx").on(t.tenantId, t.siteExternalId),
    pgPolicy("site_contacts_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${office}`,
    }),
    // Die Unterabfrage unterliegt der RLS von `site_assignments` (Baustelle: nur die eigene Einteilung).
    pgPolicy("site_contacts_select_worker", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${worker} and exists (
        select 1 from site_assignments a
        where a.tenant_id = "site_contacts"."tenant_id" and a.site_external_id = "site_contacts"."site_external_id"
          and a.start_date <= ${berlinToday} + ${sql.raw(String(ASSIGNED_LOOKAHEAD_DAYS))} and a.end_date >= ${berlinToday})`,
    }),
    ...jobPolicies("site_contacts", t),
  ],
).enableRLS();

/** Leistungen (Positionen des erteilten Auftrags, ohne Preise). Sichtbar wie `sites`. */
export const siteItems = pgTable(
  "site_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    siteExternalId: text("site_external_id").notNull(),
    /** Ordnungszahl, z. B. `01.2`. */
    position: text("position").notNull(),
    /** Titel der Gliederung. */
    title: text("title"),
    shortText: text("short_text").notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 3 }),
    unit: text("unit"),
    sortOrder: integer("sort_order").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("site_items_tenant_external_idx").on(t.tenantId, t.externalId),
    index("site_items_site_idx").on(t.tenantId, t.siteExternalId, t.sortOrder),
    pgPolicy("site_items_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${office}`,
    }),
    // Die Unterabfrage unterliegt der RLS von `sites` (Baustelle: nur aktive Baustellen).
    pgPolicy("site_items_select_worker", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${worker} and ${siteScope("site_items")}`,
    }),
    ...jobPolicies("site_items", t),
  ],
).enableRLS();

/** Material der Baustelle (aufsummiert je Artikel und Einheit, ohne Preise). Sichtbar wie `sites`. */
export const siteMaterials = pgTable(
  "site_materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    siteExternalId: text("site_external_id").notNull(),
    /** Artikel (`materials.externalId`), `null` bei freiem Text. */
    materialExternalId: text("material_external_id"),
    name: text("name").notNull(),
    quantity: numeric("quantity", { precision: 14, scale: 3 }),
    unit: text("unit"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("site_materials_tenant_external_idx").on(t.tenantId, t.externalId),
    index("site_materials_site_idx").on(t.tenantId, t.siteExternalId),
    pgPolicy("site_materials_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${office}`,
    }),
    pgPolicy("site_materials_select_worker", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${worker} and ${siteScope("site_materials")}`,
    }),
    ...jobPolicies("site_materials", t),
  ],
).enableRLS();
