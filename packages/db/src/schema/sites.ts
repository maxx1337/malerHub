import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUser, jobService, roleIn, sameTenant } from "./_rls";
import { tenants } from "./tenants";

/**
 * Stammdaten aus WinWorker (nur lesend übernommen, ADR 0024). Quelle ist der zuletzt übernommene
 * Schnappschuss der Import-API; geschrieben wird nur vom Übernahme-Job (`job_service`).
 * Fehlende Baustellen werden inaktiv gesetzt (spätere Module verweisen darauf), fehlende Kunden gelöscht.
 */

const office = roleIn("admin", "office", "management");

/**
 * Kunden. Namen können Privatpersonen sein: nur Büro, Geschäftsführung und Admin sehen sie.
 * WinWorker schickt nur Kunden mit aktiver Baustelle; wer im neuen Stand fehlt, wird gelöscht
 * (Datensparsamkeit, keine Aufbewahrung ohne Zweck).
 */
export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Schlüssel in WinWorker. */
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("customers_tenant_external_idx").on(t.tenantId, t.externalId),
    pgPolicy("customers_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${office}`,
    }),
    pgPolicy("customers_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
    pgPolicy("customers_insert_job", { for: "insert", to: jobService, withCheck: sameTenant(t.tenantId) }),
    pgPolicy("customers_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("customers_delete_job", { for: "delete", to: jobService, using: sameTenant(t.tenantId) }),
  ],
).enableRLS();

/** Baustellen bzw. Aufträge. Baustelle sieht nur aktive, ohne Kunden. */
export const sites = pgTable(
  "sites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    /** Baustellen-/Auftragsnummer, wie sie im Büro genannt wird. */
    number: text("number").notNull(),
    name: text("name").notNull(),
    street: text("street"),
    postalCode: text("postal_code"),
    city: text("city"),
    /**
     * WinWorker-Schlüssel des Kunden. Bewusst kein Fremdschlüssel: Kunden und Baustellen kommen in
     * getrennten Läufen; verknüpft wird über (`tenant_id`, `external_id`) von `customers`.
     */
    customerExternalId: text("customer_external_id"),
    active: boolean("active").notNull().default(true),
    startDate: date("start_date"),
    endDate: date("end_date"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sites_tenant_external_idx").on(t.tenantId, t.externalId),
    index("sites_tenant_active_number_idx").on(t.tenantId, t.active, t.number),
    pgPolicy("sites_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${office}`,
    }),
    pgPolicy("sites_select_worker", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${roleIn("worker")} and ${t.active}`,
    }),
    pgPolicy("sites_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
    pgPolicy("sites_insert_job", { for: "insert", to: jobService, withCheck: sameTenant(t.tenantId) }),
    pgPolicy("sites_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
  ],
).enableRLS();
