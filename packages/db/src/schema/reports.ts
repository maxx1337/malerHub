import { sql } from "drizzle-orm";
import { check, index, integer, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, currentUserId, jobService, permitted, sameTenant } from "./_rls";
import { sites } from "./sites";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Modul Meldungen: Die Baustelle meldet dem Büro einen Mangel, einen Schaden oder fehlendes Material,
 * optional mit einem Foto. Datensparsam: keine Auswertung je Person, erledigte Meldungen werden nach
 * Ablauf der Frist samt Foto gelöscht (Job, docs/privacy.md).
 */

// Standard-Rollen oder freigeschaltet (ADR 0031).
const viewer = permitted("reports.view", "admin", "office", "management");
const manager = permitted("reports.manage", "admin", "office");

export const REPORT_KINDS = [
  "material",
  "defect",
  "damage",
  "concern",
  "obstruction",
  "extra",
  "other",
] as const;
export const REPORT_STATUSES = ["open", "in_progress", "done"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type ReportKind = (typeof REPORT_KINDS)[number];

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Optional (z. B. Lager oder Fahrzeug). Baustellen werden nie gelöscht (ADR 0024). */
    siteId: uuid("site_id").references(() => sites.id),
    kind: text("kind", { enum: REPORT_KINDS }).notNull(),
    text: text("text").notNull(),
    /**
     * Wer gemeldet hat (für „Meine Meldungen“ und Rückfragen des Büros). Wird die Person gelöscht,
     * bleibt die Meldung ohne Personenbezug stehen.
     */
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    status: text("status", { enum: REPORT_STATUSES }).notNull().default("open"),
    /** Speicherschlüssel des Fotos (optional, höchstens eins). */
    photoKey: text("photo_key").unique(),
    photoByteSize: integer("photo_byte_size"),
    /** Speicherschlüssel des Vorschaubilds (Job erzeugt es nach dem Upload; leer = noch nicht da). */
    thumbKey: text("thumb_key").unique(),
    /** Idempotency-Key aus der Outbox: Wiederholungen legen keine zweite Meldung an. */
    idempotencyKey: uuid("idempotency_key").notNull().unique(),
    /** Büro per Push benachrichtigt (vom Job gesetzt, genau einmal). */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    /** Antwort des Büros an die meldende Person (beim Erledigen, freiwillig). */
    reply: text("reply"),
    /** Meldende Person per Push über das Erledigen informiert (Job; neu nach erneutem Erledigen). */
    doneNotifiedAt: timestamp("done_notified_at", { withTimezone: true }),
    /** Meldende Person über „In Arbeit“ informiert (Job; neu nach erneutem Wechsel). */
    progressNotifiedAt: timestamp("progress_notified_at", { withTimezone: true }),
    /** Büro an die lange offene Meldung erinnert (Job, genau einmal). */
    staleNotifiedAt: timestamp("stale_notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("reports_tenant_status_created_idx").on(t.tenantId, t.status, t.createdAt),
    index("reports_created_by_idx").on(t.createdBy),
    index("reports_tenant_site_idx").on(t.tenantId, t.siteId),
    check("reports_text_ck", sql`char_length(${t.text}) between 1 and 1000`),
    check("reports_done_ck", sql`(${t.status} = 'done') = (${t.doneAt} is not null)`),
    check("reports_reply_ck", sql`char_length(${t.reply}) between 1 and 500`),
    check("reports_photo_ck", sql`(${t.photoKey} is null) = (${t.photoByteSize} is null)`),
    check("reports_thumb_ck", sql`${t.thumbKey} is null or ${t.photoKey} is not null`),
    // Büro, Geschäftsführung, Admin (oder freigeschaltet): alle Meldungen des Betriebs; sonst nur eigene.
    pgPolicy("reports_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${viewer} or ${t.createdBy} = ${currentUserId})`,
    }),
    // Melden darf jede Person, nur im eigenen Namen, nur offen und nur zu einer Baustelle, die sie
    // sehen darf (die Unterabfrage unterliegt der RLS von `sites`: Baustelle nur aktive).
    pgPolicy("reports_insert_own", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.createdBy} = ${currentUserId} and ${t.status} = 'open' and ${t.notifiedAt} is null and ${t.reply} is null and ${t.doneNotifiedAt} is null and ${t.progressNotifiedAt} is null and ${t.staleNotifiedAt} is null and (${t.siteId} is null or exists (select 1 from sites s where s.id = ${t.siteId}))`,
    }),
    // Erledigt/wieder offen: Admin und Büro oder freigeschaltet (Spalten begrenzt per GRANT).
    pgPolicy("reports_update", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager}`,
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("reports_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
    pgPolicy("reports_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
    // Löschfrist: nur erledigte Meldungen.
    pgPolicy("reports_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.status} = 'done'`,
    }),
  ],
).enableRLS();
