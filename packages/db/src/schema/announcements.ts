import { sql } from "drizzle-orm";
import { boolean, check, date, index, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, jobService, permitted, sameTenant } from "./_rls";
import { tenants } from "./tenants";

/**
 * Modul Aushänge: Büro und Admin informieren alle im Betrieb (Betriebsurlaub, neue Regeln, Termine).
 * Bewusst ohne Verfasser und ohne Lesebestätigung je Person (keine Verhaltenskontrolle); „neu“ zählt
 * jede Person nur für sich über `inbox_reads`. Mit Ablaufdatum löscht der Job den Aushang danach.
 */

// Admin und Büro oder freigeschaltet (ADR 0031).
const editor = permitted("announcements.manage", "admin", "office");

export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** Oben angeheftet (z. B. Betriebsurlaub). */
    pinned: boolean("pinned").notNull().default(false),
    /** Letzter Tag, an dem der Aushang gilt; danach löscht ihn der Job. Ohne: bis jemand ihn löscht. */
    expiresOn: date("expires_on"),
    /** Alle per Push informiert (vom Job gesetzt, genau einmal). */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("announcements_tenant_created_idx").on(t.tenantId, t.createdAt),
    check("announcements_title_ck", sql`char_length(${t.title}) between 1 and 120`),
    check("announcements_body_ck", sql`char_length(${t.body}) between 1 and 4000`),
    // Lesen: alle im Betrieb.
    pgPolicy("announcements_select", { for: "select", to: appUser, using: sameTenant(t.tenantId) }),
    // Schreiben: Admin und Büro oder freigeschaltet (Spalten begrenzt per GRANT).
    pgPolicy("announcements_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${editor} and ${t.notifiedAt} is null`,
    }),
    pgPolicy("announcements_update", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${editor}`,
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("announcements_delete", {
      for: "delete",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${editor}`,
    }),
    pgPolicy("announcements_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
    pgPolicy("announcements_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
    // Ablauf: nur abgelaufene Aushänge.
    pgPolicy("announcements_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.expiresOn} < (now() at time zone 'Europe/Berlin')::date`,
    }),
  ],
).enableRLS();
