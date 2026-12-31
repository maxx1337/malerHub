import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService, permitted } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Modul Führerscheinkontrolle (Halterhaftung). Datensparsam: Fotos liegen nur bis zur Prüfung im
 * Speicher; dauerhaft bleiben Prüfdatum, Prüfer, Klassen, Ablaufdatum und Ergebnis.
 */

const inTenant = (tenantId: unknown) => sql`${tenantId} = ${currentTenantId}`;
// Standard-Rollen oder freigeschaltet (ADR 0031): Verwalten (Fahrer, Einstellungen) und Prüfen
// (Fotos, Bestätigen/Ablehnen) getrennt. Beide schließen das Sehen ein.
const viewer = permitted("license.view", "admin", "office", "management");
const manager = permitted("license.manage", "admin", "office");
const reviewer = permitted("license.review", "admin", "office");

/** Einstellungen je Betrieb (eine Zeile). Keine betriebsspezifischen Werte im Code. */
export const licenseCheckSettings = pgTable(
  "license_check_settings",
  {
    tenantId: uuid("tenant_id")
      .primaryKey()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Zuständige Person im Büro (bekommt Eskalationen per E-Mail). */
    responsibleUserId: uuid("responsible_user_id").references(() => users.id, { onDelete: "set null" }),
    intervalMonths: integer("interval_months").notNull().default(6),
    firstReminderDays: integer("first_reminder_days").notNull().default(3),
    secondReminderDays: integer("second_reminder_days").notNull().default(7),
    escalationDays: integer("escalation_days").notNull().default(10),
    expiryWarningDays: integer("expiry_warning_days").notNull().default(30),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("license_check_settings_interval_ck", sql`${t.intervalMonths} between 1 and 24`),
    check(
      "license_check_settings_days_ck",
      sql`${t.firstReminderDays} > 0 and ${t.secondReminderDays} > ${t.firstReminderDays} and ${t.escalationDays} > ${t.secondReminderDays} and ${t.expiryWarningDays} between 1 and 365`,
    ),
    pgPolicy("license_check_settings_select", {
      for: "select",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${viewer}`,
    }),
    pgPolicy("license_check_settings_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${inTenant(t.tenantId)} and ${manager}`,
    }),
    pgPolicy("license_check_settings_update", {
      for: "update",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${manager}`,
      withCheck: sql`${inTenant(t.tenantId)}`,
    }),
    pgPolicy("license_check_settings_select_job", {
      for: "select",
      to: jobService,
      using: inTenant(t.tenantId),
    }),
  ],
).enableRLS();

/** Wer fahren darf und welche Klassen nötig sind (festgelegt vom Büro). */
export const licenseDrivers = pgTable(
  "license_drivers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    requiredClasses: text("required_classes").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("license_drivers_tenant_idx").on(t.tenantId),
    pgPolicy("license_drivers_select", {
      for: "select",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and (${viewer} or ${t.userId} = ${currentUserId})`,
    }),
    pgPolicy("license_drivers_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${inTenant(t.tenantId)} and ${manager}`,
    }),
    pgPolicy("license_drivers_update", {
      for: "update",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${manager}`,
      withCheck: sql`${inTenant(t.tenantId)}`,
    }),
    pgPolicy("license_drivers_delete", {
      for: "delete",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${manager}`,
    }),
    pgPolicy("license_drivers_select_job", { for: "select", to: jobService, using: inTenant(t.tenantId) }),
  ],
).enableRLS();

/**
 * Eine Kontrolle je Fahrer und Prüfzeitraum. `open` = Fotos fehlen oder Prüfung steht aus
 * („eingereicht“ ergibt sich aus vorhandenen Fotos), `approved` = geprüft.
 * Abgelehnt: bleibt `open` mit `rejection_reason`, Fotos werden verworfen.
 */
export const licenseChecks = pgTable(
  "license_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    // Kein Kaskadenlöschen: Prüfnachweise haben eine Aufbewahrungsfrist (docs/privacy.md). Wer noch
    // Kontrollen hat, kann nicht gelöscht werden (nur gesperrt); der Aufräum-Job löscht sie nach Fristende.
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    status: text("status", { enum: ["open", "approved"] })
      .notNull()
      .default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Benachrichtigungen (vom Job gesetzt; je Stufe genau einmal).
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    firstReminderAt: timestamp("first_reminder_at", { withTimezone: true }),
    secondReminderAt: timestamp("second_reminder_at", { withTimezone: true }),
    escalatedAt: timestamp("escalated_at", { withTimezone: true }),
    expiryWarnedAt: timestamp("expiry_warned_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    /** Hinweis „bitte neu fotografieren“ gesendet (Job). */
    rejectionNotifiedAt: timestamp("rejection_notified_at", { withTimezone: true }),
    /** Büro über eingereichte Fotos informiert (Job; nach einer Ablehnung erneut). */
    submissionNotifiedAt: timestamp("submission_notified_at", { withTimezone: true }),
    // Ergebnis der Prüfung (bleibt als Nachweis).
    checkedOn: date("checked_on"),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Name des Prüfers zum Prüfzeitpunkt (Nachweis, auch wenn die Person später gelöscht wird). */
    reviewerName: text("reviewer_name"),
    licenseClasses: text("license_classes").array(),
    /** `null` = unbefristet (alte Führerscheine). */
    licenseExpiresOn: date("license_expires_on"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("license_checks_tenant_user_idx").on(t.tenantId, t.userId),
    // Höchstens eine offene Kontrolle je Person: Anlegen ist dadurch idempotent.
    uniqueIndex("license_checks_one_open_uq").on(t.userId).where(sql`${t.status} = 'open'`),
    check(
      "license_checks_approved_ck",
      sql`${t.status} <> 'approved' or (${t.checkedOn} is not null and ${t.reviewerName} is not null and ${t.licenseClasses} is not null)`,
    ),
    pgPolicy("license_checks_select", {
      for: "select",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and (${viewer} or ${t.userId} = ${currentUserId})`,
    }),
    pgPolicy("license_checks_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${inTenant(t.tenantId)} and (${manager} or ${reviewer}) and ${t.status} = 'open'`,
    }),
    // Prüfen: Admin/Büro, aber nie die eigene Kontrolle.
    pgPolicy("license_checks_update", {
      for: "update",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${reviewer} and ${t.userId} <> ${currentUserId}`,
      withCheck: sql`${inTenant(t.tenantId)} and ${t.userId} <> ${currentUserId}`,
    }),
    pgPolicy("license_checks_delete", {
      for: "delete",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${manager} and ${t.status} = 'open'`,
    }),
    pgPolicy("license_checks_select_job", { for: "select", to: jobService, using: inTenant(t.tenantId) }),
    pgPolicy("license_checks_insert_job", {
      for: "insert",
      to: jobService,
      withCheck: sql`${inTenant(t.tenantId)} and ${t.status} = 'open'`,
    }),
    pgPolicy("license_checks_update_job", {
      for: "update",
      to: jobService,
      using: inTenant(t.tenantId),
      withCheck: inTenant(t.tenantId),
    }),
    // Aufbewahrungsfrist abgelaufen (docs/privacy.md): nur geprüfte Kontrollen.
    pgPolicy("license_checks_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${inTenant(t.tenantId)} and ${t.status} = 'approved'`,
    }),
  ],
).enableRLS();

/**
 * Fotos (Vorder-/Rückseite) bis zur Prüfung. Nach Bestätigung oder Ablehnung werden sie verworfen
 * (`discarded_at`) und sofort aus dem Speicher gelöscht; ein Job wiederholt das bei Fehlern.
 */
export const licenseCheckPhotos = pgTable(
  "license_check_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    checkId: uuid("check_id")
      .notNull()
      .references(() => licenseChecks.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    side: text("side", { enum: ["front", "back"] }).notNull(),
    storageKey: text("storage_key").notNull().unique(),
    byteSize: integer("byte_size").notNull(),
    /** Idempotency-Key aus der Outbox: Wiederholungen speichern nichts doppelt. */
    idempotencyKey: uuid("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
  },
  (t) => [
    index("license_check_photos_check_idx").on(t.checkId),
    index("license_check_photos_discarded_idx").on(t.tenantId).where(sql`${t.discardedAt} is not null`),
    uniqueIndex("license_check_photos_side_uq").on(t.checkId, t.side).where(sql`${t.discardedAt} is null`),
    // Fotos: nur Admin/Büro und die Person selbst (nicht die Geschäftsführung).
    pgPolicy("license_check_photos_select", {
      for: "select",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and (${manager} or ${reviewer} or ${t.userId} = ${currentUserId})`,
    }),
    // Hochladen nur für die eigene, offene Kontrolle.
    pgPolicy("license_check_photos_insert_own", {
      for: "insert",
      to: appUser,
      withCheck: sql`${inTenant(t.tenantId)} and ${t.userId} = ${currentUserId} and ${t.discardedAt} is null and exists (
        select 1 from license_checks c
        where c.id = ${t.checkId} and c.user_id = ${currentUserId} and c.status = 'open'
      )`,
    }),
    // Verwerfen (neu aufnehmen bzw. nach der Prüfung): nur noch nicht verworfene Fotos.
    pgPolicy("license_check_photos_update", {
      for: "update",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${t.discardedAt} is null and (${manager} or ${reviewer} or ${t.userId} = ${currentUserId})`,
      withCheck: sql`${inTenant(t.tenantId)} and ${t.discardedAt} is not null`,
    }),
    // Löschen nur verworfener Fotos (nachdem die Datei gelöscht ist).
    pgPolicy("license_check_photos_delete", {
      for: "delete",
      to: appUser,
      using: sql`${inTenant(t.tenantId)} and ${t.discardedAt} is not null and (${manager} or ${reviewer} or ${t.userId} = ${currentUserId})`,
    }),
    pgPolicy("license_check_photos_select_job", {
      for: "select",
      to: jobService,
      using: inTenant(t.tenantId),
    }),
    pgPolicy("license_check_photos_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${inTenant(t.tenantId)} and ${t.discardedAt} is not null`,
    }),
  ],
).enableRLS();
