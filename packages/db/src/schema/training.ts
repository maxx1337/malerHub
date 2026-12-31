import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUser, currentUserId, jobService, permitted, sameTenant } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Modul Sicherheitsunterweisung (ADR 0035). Datensparsam: gespeichert wird nur „bestanden am“, nie
 * Punkte, Versuche oder Dauer. Das Gespräch ist eine eigene Tabelle, damit die Datenbank selbst
 * sicherstellt, dass niemand sein eigenes Gespräch bestätigt und ohne Gespräch nicht unterschreibt.
 */

// Standard-Rollen oder freigeschaltet (ADR 0031). Verwalten und Unterweisen schließen das Sehen ein.
const viewer = permitted("training.view", "admin", "office", "management");
const manager = permitted("training.manage", "admin", "office");
const instructor = permitted("training.instruct", "admin", "office");

/** Unterabfragen laufen unter RLS der jeweiligen Tabelle, sehen also nur den eigenen Betrieb. */
const assignedToMe = (topicId: AnyPgColumn) =>
  sql`exists (select 1 from training_assignments a where a.topic_id = ${topicId} and a.user_id = ${currentUserId})`;
/** Eigene gespeicherte Daten bleiben lesbar, auch wenn die Zuweisung aufgehoben ist (Auskunft, Nachweis). */
const inMyData = (topicId: AnyPgColumn) =>
  sql`(exists (select 1 from training_records r where r.topic_id = ${topicId} and r.user_id = ${currentUserId})
    or exists (select 1 from training_talks k where k.topic_id = ${topicId} and k.user_id = ${currentUserId})
    or exists (select 1 from training_questions q where q.topic_id = ${topicId} and q.user_id = ${currentUserId}))`;
const inMyRecords = (versionId: AnyPgColumn) =>
  sql`exists (select 1 from training_records r where r.version_id = ${versionId} and r.user_id = ${currentUserId})`;
const personOfTenant = (userId: AnyPgColumn) =>
  sql`exists (select 1 from users u where u.id = ${userId} and u.tenant_id = app_current_tenant_id())`;
const topicOfTenant = (topicId: AnyPgColumn) =>
  sql`exists (select 1 from training_topics tt where tt.id = ${topicId})`;

/** Thema mit seinen Regeln. Der Inhalt steht in `training_versions`. */
export const trainingTopics = pgTable(
  "training_topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    intervalMonths: integer("interval_months").notNull().default(12),
    /** Tätigkeiten mit Gefahrstoffen (§ 14 GefStoffV): mündliche Unterweisung ist Pflicht. */
    hazardous: boolean("hazardous").notNull().default(false),
    talkRequired: boolean("talk_required").notNull().default(true),
    /** Zusätzlich auf Papier unterschreiben (gedruckte Teilnehmerliste). */
    paperRequired: boolean("paper_required").notNull().default(false),
    /** Weiterführendes Video, z. B. der Berufsgenossenschaft. Öffnet außerhalb der App. */
    videoUrl: text("video_url"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_topics_tenant_idx").on(t.tenantId),
    check("training_topics_title_ck", sql`char_length(${t.title}) between 1 and 120`),
    check("training_topics_interval_ck", sql`${t.intervalMonths} between 1 and 24`),
    check("training_topics_hazardous_ck", sql`not ${t.hazardous} or ${t.talkRequired}`),
    check(
      "training_topics_video_ck",
      sql`starts_with(${t.videoUrl}, 'https://') and char_length(${t.videoUrl}) <= 500`,
    ),
    pgPolicy("training_topics_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${viewer} or ${assignedToMe(t.id)} or ${inMyData(t.id)})`,
    }),
    pgPolicy("training_topics_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${manager}`,
    }),
    pgPolicy("training_topics_update", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager}`,
      withCheck: sameTenant(t.tenantId),
    }),
    // Nur ohne Nachweise möglich (Fremdschlüssel); sonst archivieren.
    pgPolicy("training_topics_delete", {
      for: "delete",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager}`,
    }),
    pgPolicy("training_topics_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
  ],
).enableRLS();

/**
 * Hochgeladenes SCORM-Paket. Dateien und Dateiliste liegen unter `training/<tenantId>/<id>/`. Unbrauchbare Pakete
 * bekommen `deleting`; der Job löscht erst die Dateien, dann die Zeile. So bleibt nichts liegen.
 */
export const trainingPackages = pgTable(
  "training_packages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["uploading", "ready", "deleting"] })
      .notNull()
      .default("uploading"),
    title: text("title").notNull().default(""),
    /** Größe der Zip-Datei. */
    byteSize: integer("byte_size").notNull(),
    launchPath: text("launch_path"),
    fileCount: integer("file_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_packages_tenant_idx").on(t.tenantId),
    check("training_packages_size_ck", sql`${t.byteSize} between 1 and 157286400`),
    check(
      "training_packages_ready_ck",
      sql`${t.status} <> 'ready' or (${t.launchPath} is not null and ${t.fileCount} > 0)`,
    ),
    pgPolicy("training_packages_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${viewer} or exists (
        select 1 from training_versions v where v.package_id = ${t.id} and v.published_at is not null
      ))`,
    }),
    pgPolicy("training_packages_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${manager} and ${t.status} = 'uploading'`,
    }),
    pgPolicy("training_packages_update", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager} and ${t.status} <> 'deleting'`,
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("training_packages_select_job", {
      for: "select",
      to: jobService,
      using: sameTenant(t.tenantId),
    }),
    // Nur aussortierte Pakete und abgebrochene Uploads.
    pgPolicy("training_packages_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and (${t.status} = 'deleting' or (${t.status} = 'uploading' and ${t.createdAt} < now() - interval '1 day'))`,
    }),
  ],
).enableRLS();

/** Quizfrage. `correct` verlässt den Server nur in der Büroansicht. */
export interface TrainingQuizQuestion {
  text: string;
  options: string[];
  correct: number[];
  /** Erklärung nach einer falschen Antwort. */
  hint: string;
}

/**
 * Inhalt eines Themas. Veröffentlichte Versionen sind unveränderlich: Der Nachweis zeigt, was
 * vermittelt wurde. Je Thema höchstens ein Entwurf.
 */
export const trainingVersions = pgTable(
  "training_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => trainingTopics.id, { onDelete: "cascade" }),
    /** Titel zum Zeitpunkt der Veröffentlichung (steht im Nachweis). */
    title: text("title").notNull(),
    kind: text("kind", { enum: ["quiz", "scorm"] })
      .notNull()
      .default("quiz"),
    /** Inhalt in Stichworten bzw. Lerntext (Markdown). */
    body: text("body").notNull().default(""),
    questions: jsonb("questions").$type<TrainingQuizQuestion[]>().notNull().default([]),
    packageId: uuid("package_id").references(() => trainingPackages.id),
    /** Zählt jede Änderung am Entwurf: Speichern gelingt nur mit dem Stand, der geladen wurde. */
    revision: integer("revision").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_versions_topic_idx").on(t.tenantId, t.topicId),
    index("training_versions_package_idx").on(t.packageId),
    uniqueIndex("training_versions_one_draft_uq").on(t.topicId).where(sql`${t.publishedAt} is null`),
    check("training_versions_title_ck", sql`char_length(${t.title}) between 1 and 120`),
    check("training_versions_body_ck", sql`char_length(${t.body}) <= 20000`),
    // Veröffentlicht nur mit Inhalt. Der Text ist immer Pflicht (Nachweis des vermittelten Inhalts).
    check(
      "training_versions_published_ck",
      sql`${t.publishedAt} is null or (char_length(btrim(${t.body})) > 0 and ((${t.kind} = 'quiz' and jsonb_array_length(${t.questions}) > 0) or (${t.kind} = 'scorm' and ${t.packageId} is not null)))`,
    ),
    pgPolicy("training_versions_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${viewer} or (${t.publishedAt} is not null and (${assignedToMe(t.topicId)} or ${inMyRecords(t.id)})))`,
    }),
    pgPolicy("training_versions_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${manager} and ${t.publishedAt} is null and ${topicOfTenant(t.topicId)}`,
    }),
    pgPolicy("training_versions_update", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager} and ${t.publishedAt} is null`,
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("training_versions_delete", {
      for: "delete",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager} and ${t.publishedAt} is null`,
    }),
    pgPolicy("training_versions_select_job", {
      for: "select",
      to: jobService,
      using: sameTenant(t.tenantId),
    }),
  ],
).enableRLS();

/** Wer welches Thema bis wann braucht. */
export const trainingAssignments = pgTable(
  "training_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => trainingTopics.id, { onDelete: "cascade" }),
    /** Eigener Abstand, z. B. 6 Monate unter 18 (§ 29 JArbSchG). Ohne: der des Themas. */
    intervalMonths: integer("interval_months"),
    dueOn: date("due_on").notNull(),
    /** Neuer Termin gilt vor dem letzten Nachweis (z. B. erneute Unterweisung nach einem Unfall). */
    dueSetAt: timestamp("due_set_at", { withTimezone: true }).notNull().defaultNow(),
    /** Fälligkeit, zu der schon informiert bzw. erinnert wurde (Job; je Fälligkeit genau einmal). */
    notifiedFor: date("notified_for"),
    remindedFor: date("reminded_for"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("training_assignments_user_topic_uq").on(t.userId, t.topicId),
    index("training_assignments_tenant_topic_idx").on(t.tenantId, t.topicId),
    check("training_assignments_interval_ck", sql`${t.intervalMonths} between 1 and 24`),
    pgPolicy("training_assignments_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${viewer} or ${t.userId} = ${currentUserId})`,
    }),
    pgPolicy("training_assignments_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${manager} and ${personOfTenant(t.userId)} and ${topicOfTenant(t.topicId)}`,
    }),
    pgPolicy("training_assignments_update", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager}`,
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("training_assignments_delete", {
      for: "delete",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager}`,
    }),
    pgPolicy("training_assignments_select_job", {
      for: "select",
      to: jobService,
      using: sameTenant(t.tenantId),
    }),
    pgPolicy("training_assignments_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
  ],
).enableRLS();

/**
 * Geführtes Gespräch mit einer Person. Bestätigt nur die unterweisende Person selbst, nie die
 * unterwiesene. Kein Kaskadenlöschen der Person (Aufbewahrung, docs/privacy.md).
 */
export const trainingTalks = pgTable(
  "training_talks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => trainingTopics.id),
    heldOn: date("held_on").notNull(),
    instructorUserId: uuid("instructor_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Name zum Zeitpunkt des Gesprächs (Nachweis, auch wenn die Person später gelöscht wird). */
    instructorName: text("instructor_name").notNull(),
    /** Person informiert, dass sie unterschreiben kann (Job, genau einmal). */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_talks_tenant_idx").on(t.tenantId, t.topicId, t.userId),
    unique("training_talks_once_uq").on(t.userId, t.topicId, t.heldOn),
    check("training_talks_not_self_ck", sql`${t.instructorUserId} <> ${t.userId}`),
    pgPolicy("training_talks_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${viewer} or ${t.userId} = ${currentUserId})`,
    }),
    pgPolicy("training_talks_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${instructor} and ${t.instructorUserId} = ${currentUserId} and ${t.userId} <> ${currentUserId} and ${personOfTenant(t.userId)} and ${topicOfTenant(t.topicId)}`,
    }),
    // Irrtum korrigieren: nur eigene Bestätigungen, und nur solange kein Nachweis darauf verweist.
    pgPolicy("training_talks_delete", {
      for: "delete",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${instructor} and ${t.instructorUserId} = ${currentUserId}`,
    }),
    pgPolicy("training_talks_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
    pgPolicy("training_talks_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("training_talks_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.heldOn} < (now() - interval '3 years')::date`,
    }),
  ],
).enableRLS();

/**
 * Nachweis: entsteht beim Bestehen, wird mit der Unterschrift abgeschlossen und ist danach
 * unveränderlich. Fehler werden storniert und neu erfasst.
 */
export const trainingRecords = pgTable(
  "training_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => trainingTopics.id),
    versionId: uuid("version_id")
      .notNull()
      .references(() => trainingVersions.id),
    passedAt: timestamp("passed_at", { withTimezone: true }).notNull().defaultNow(),
    /** Regeln des Themas zum Zeitpunkt des Bestehens. */
    talkRequired: boolean("talk_required").notNull(),
    paperRequired: boolean("paper_required").notNull(),
    talkId: uuid("talk_id").references(() => trainingTalks.id),
    /** Unterweisende über das offene Gespräch informiert (Job, genau einmal). */
    talkNotifiedAt: timestamp("talk_notified_at", { withTimezone: true }),
    signedAt: timestamp("signed_at", { withTimezone: true }),
    /** Mit dem Finger gezeichnet oder per Knopf bestätigt (Barrierefreiheit). */
    signatureKind: text("signature_kind", { enum: ["drawn", "confirmed"] }),
    /** Nur das fertige Bild (PNG, Base64), nie Druck oder Tempo. */
    signaturePng: text("signature_png"),
    /** Unterschriebene Papierliste liegt im Büro. */
    paperFiledOn: date("paper_filed_on"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_records_tenant_idx").on(t.tenantId, t.topicId, t.userId),
    index("training_records_version_idx").on(t.versionId),
    uniqueIndex("training_records_one_open_uq")
      .on(t.userId, t.topicId)
      .where(sql`${t.signedAt} is null and ${t.cancelledAt} is null`),
    // Ein Gespräch zählt für genau einen gültigen Nachweis.
    uniqueIndex("training_records_talk_uq").on(t.talkId).where(sql`${t.cancelledAt} is null`),
    check(
      "training_records_signed_ck",
      sql`(${t.signedAt} is null and ${t.signatureKind} is null and ${t.signaturePng} is null) or (${t.signedAt} is not null and ${t.signatureKind} is not null and (not ${t.talkRequired} or ${t.talkId} is not null))`,
    ),
    check(
      "training_records_signature_ck",
      sql`(${t.signatureKind} = 'drawn') = (${t.signaturePng} is not null) and char_length(${t.signaturePng}) <= 140000`,
    ),
    pgPolicy("training_records_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${viewer} or ${t.userId} = ${currentUserId})`,
    }),
    // Bestehen: nur für sich selbst, nur zugewiesene und veröffentlichte Inhalte.
    pgPolicy("training_records_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.userId} = ${currentUserId} and ${t.signedAt} is null and ${t.cancelledAt} is null and ${assignedToMe(t.topicId)} and exists (
        select 1 from training_versions v
        where v.id = ${t.versionId} and v.topic_id = ${t.topicId} and v.published_at is not null
      )`,
    }),
    // Unterschreiben: nur die Person selbst, das Gespräch muss ihres zu diesem Thema sein.
    pgPolicy("training_records_sign", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${t.userId} = ${currentUserId} and ${t.signedAt} is null and ${t.cancelledAt} is null`,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.userId} = ${currentUserId} and ${t.signedAt} is not null and ${t.cancelledAt} is null and (${t.talkId} is null or exists (
        select 1 from training_talks k
        where k.id = ${t.talkId} and k.user_id = ${t.userId} and k.topic_id = ${t.topicId}
      ))`,
    }),
    // Büro: Papierliste vermerken oder stornieren, nur bei unterschriebenen Nachweisen.
    pgPolicy("training_records_manage", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${manager} and ${t.signedAt} is not null and ${t.cancelledAt} is null`,
      // Mit Rolle: Prüfungen mehrerer Policies gelten als „oder“, sonst hebelte diese die obere aus.
      withCheck: sql`${sameTenant(t.tenantId)} and ${manager} and ${t.signedAt} is not null`,
    }),
    pgPolicy("training_records_select_job", { for: "select", to: jobService, using: sameTenant(t.tenantId) }),
    // Nur „über das Gespräch informiert“ vermerken (GRANT nur auf diese Spalte), nie an unterschriebenen Nachweisen.
    pgPolicy("training_records_update_job", {
      for: "update",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.signedAt} is null and ${t.cancelledAt} is null`,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.signedAt} is null and ${t.cancelledAt} is null`,
    }),
    // Aufbewahrung (docs/privacy.md): Nachweise nie vor drei Jahren, nicht abgeschlossene nach einem Jahr.
    pgPolicy("training_records_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and (${t.signedAt} < now() - interval '3 years' or (${t.signedAt} is null and ${t.passedAt} < now() - interval '1 year'))`,
    }),
  ],
).enableRLS();

/** Rückfrage zu einem Thema. Der Text wird 30 Tage nach der Klärung gelöscht. */
export const trainingQuestions = pgTable(
  "training_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => trainingTopics.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    /** Antwort in der App; leer, wenn persönlich geklärt. */
    answer: text("answer"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    /** Person über die Antwort informiert (Job, genau einmal). */
    answerNotifiedAt: timestamp("answer_notified_at", { withTimezone: true }),
    /** Unterweisende über die neue Rückfrage informiert (Job, genau einmal). */
    officeNotifiedAt: timestamp("office_notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_questions_tenant_idx").on(t.tenantId, t.topicId),
    check("training_questions_body_ck", sql`char_length(${t.body}) between 1 and 1000`),
    check(
      "training_questions_answer_ck",
      sql`char_length(${t.answer}) <= 2000 and (${t.answer} is null or ${t.resolvedAt} is not null)`,
    ),
    // Texte sehen nur die Person selbst und wer unterweist (nicht die Geschäftsführung).
    pgPolicy("training_questions_select", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and (${instructor} or ${t.userId} = ${currentUserId})`,
    }),
    pgPolicy("training_questions_insert", {
      for: "insert",
      to: appUser,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.userId} = ${currentUserId} and ${t.resolvedAt} is null and ${assignedToMe(t.topicId)}`,
    }),
    pgPolicy("training_questions_update", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${instructor} and ${t.resolvedAt} is null`,
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("training_questions_select_job", {
      for: "select",
      to: jobService,
      using: sameTenant(t.tenantId),
    }),
    pgPolicy("training_questions_update_job", {
      for: "update",
      to: jobService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
    pgPolicy("training_questions_delete_job", {
      for: "delete",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.resolvedAt} < now() - interval '30 days'`,
    }),
  ],
).enableRLS();
