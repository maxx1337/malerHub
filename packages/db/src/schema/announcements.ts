import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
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
    /** Nach einer Änderung auf Wunsch erneut angekündigt: gilt wieder für alle als neu. Ohne: nie. */
    reannouncedAt: timestamp("reannounced_at", { withTimezone: true }),
    /** Bild (optional, höchstens eins): neue ID je Bildversion, damit ein alter Link nie das neue Bild zeigt. */
    photoId: uuid("photo_id").unique(),
    photoKey: text("photo_key").unique(),
    photoByteSize: integer("photo_byte_size"),
    /** Beschreibung für Screenreader, mit Bild Pflicht. */
    photoAlt: text("photo_alt"),
    thumbKey: text("thumb_key").unique(),
    /** Zählt jede Änderung: Speichern gelingt nur mit dem Stand, der geladen wurde. */
    revision: integer("revision").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("announcements_tenant_created_idx").on(t.tenantId, t.createdAt),
    check("announcements_title_ck", sql`char_length(${t.title}) between 1 and 120`),
    check("announcements_body_ck", sql`char_length(${t.body}) between 1 and 4000`),
    // Bild ganz oder gar nicht.
    check(
      "announcements_photo_ck",
      sql`num_nonnulls(${t.photoId}, ${t.photoKey}, ${t.photoByteSize}, ${t.photoAlt}, ${t.thumbKey}) in (0, 5)`,
    ),
    check("announcements_photo_size_ck", sql`${t.photoByteSize} between 1 and 10485760`),
    check(
      "announcements_photo_alt_ck",
      sql`char_length(${t.photoAlt}) <= 300 and char_length(btrim(${t.photoAlt})) >= 1`,
    ),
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

/**
 * Verarbeitete Uploads (Idempotency-Key der Outbox), ohne Person und Inhalt. Bleibt auch nach dem
 * Löschen des Aushangs: Ein alter, erneut gesendeter Upload legt ihn sonst wieder an.
 */
export const announcementRequests = pgTable(
  "announcement_requests",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    idempotencyKey: uuid("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.idempotencyKey] }),
    pgPolicy("announcement_requests_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${editor}`,
    }),
    pgPolicy("announcement_requests_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${editor}`,
    }),
  ],
).enableRLS();

/**
 * Offene Löschaufträge für Bilddateien. Eingetragen in derselben Transaktion, die den Verweis entfernt;
 * der Job löscht die Datei und danach den Auftrag. So geht auch nach einem Absturz keine Datei verloren.
 */
export const announcementFileDeletions = pgTable(
  "announcement_file_deletions",
  {
    storageKey: text("storage_key").primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("announcement_file_deletions_tenant_idx").on(t.tenantId),
    // Nur Dateien der Aushänge des eigenen Betriebs, nie die eines anderen Moduls.
    check(
      "announcement_file_deletions_key_ck",
      sql`starts_with(${t.storageKey}, 'announcements/' || ${t.tenantId}::text || '/')`,
    ),
    pgPolicy("announcement_file_deletions_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${editor}`,
    }),
    pgPolicy("announcement_file_deletions_select_job", {
      for: "select",
      to: jobService,
      using: sameTenant(t.tenantId),
    }),
    pgPolicy("announcement_file_deletions_insert_job", {
      for: "insert",
      to: jobService,
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("announcement_file_deletions_delete_job", {
      for: "delete",
      to: jobService,
      using: sameTenant(t.tenantId),
    }),
  ],
).enableRLS();
