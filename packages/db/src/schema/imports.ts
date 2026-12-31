import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  appUser,
  currentTenantId,
  importService,
  jobService,
  operatorService,
  roleIn,
  sameTenant,
} from "./_rls";
import { tenants } from "./tenants";

/**
 * Import-Schnittstelle für den WinWorker-Sync-Dienst (ADR 0013, 0016).
 * Die Import-API schreibt ausschließlich in diese Tabellen (Staging). Die Übernahme in
 * Fachtabellen (`customers`, `sites`) macht der Job `winworker-apply` (ADR 0024).
 */

/** API-Schlüssel pro Betrieb. Gespeichert wird nur der SHA-256-Hash; Anlage durch den Provider. */
export const importApiKeys = pgTable(
  "import_api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Bezeichnung, z. B. „Büro-Server“. */
    name: text("name").notNull(),
    /** Erste Zeichen des Schlüssels zum Wiedererkennen (kein Geheimnis). */
    keyPrefix: text("key_prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("import_api_keys_tenant_idx").on(t.tenantId),
    pgPolicy("import_api_keys_select_admin", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${roleIn("admin")}`,
    }),
    // Widerrufen durch Admin (GRANT nur auf revoked_at), nur gültige Schlüssel, kein Zurücknehmen.
    pgPolicy("import_api_keys_update_admin", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${roleIn("admin")} and ${t.revokedAt} is null`,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.revokedAt} is not null`,
    }),
    // Schlüssel-Suche vor dem Mandanten-Kontext: nur gültige Schlüssel (GRANT nur id, tenant_id, key_hash,
    // revoked_at); sobald der Mandant gesetzt ist, nur noch dessen Schlüssel.
    // Provider-Oberfläche: im gewählten Betrieb sehen (ohne Hash), anlegen, widerrufen (ADR 0021).
    pgPolicy("import_api_keys_select_operator", {
      for: "select",
      to: operatorService,
      using: sameTenant(t.tenantId),
    }),
    pgPolicy("import_api_keys_insert_operator", {
      for: "insert",
      to: operatorService,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.revokedAt} is null`,
    }),
    pgPolicy("import_api_keys_update_operator", {
      for: "update",
      to: operatorService,
      using: sql`${sameTenant(t.tenantId)} and ${t.revokedAt} is null`,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.revokedAt} is not null`,
    }),
    pgPolicy("import_api_keys_select_import_service", {
      for: "select",
      to: importService,
      using: sql`${t.revokedAt} is null and (${currentTenantId} is null or ${sameTenant(t.tenantId)})`,
    }),
  ],
).enableRLS();

/** Ein Sync-Lauf je Entität. Wird erst „complete“, wenn alle Blöcke da sind. */
export const importRuns = pgTable(
  "import_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    /** Lauf-ID des Sync-Dienstes. */
    runId: uuid("run_id").notNull(),
    entity: text("entity", {
      enum: [
        "customers",
        "sites",
        "employees",
        "materials",
        "assignments",
        "siteContacts",
        "siteItems",
        "siteMaterials",
      ],
    }).notNull(),
    chunksTotal: integer("chunks_total").notNull(),
    receivedChunks: integer("received_chunks").array().notNull().default(sql`'{}'::integer[]`),
    rowCount: integer("row_count").notNull().default(0),
    /** `held` = deutlich kleiner als der letzte Schnappschuss, wird nicht übernommen (Prüfung nötig). */
    status: text("status", { enum: ["receiving", "complete", "held"] })
      .notNull()
      .default("receiving"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /** Vom Übernahme-Job in die Fachtabellen übernommen (nur `complete`). */
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    /** Admins über den zurückgehaltenen Lauf informiert (Job). Geht auf den nächsten zurückgehaltenen über. */
    heldNotifiedAt: timestamp("held_notified_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("import_runs_tenant_run_entity_idx").on(t.tenantId, t.runId, t.entity),
    index("import_runs_tenant_entity_status_idx").on(t.tenantId, t.entity, t.status),
    pgPolicy("import_runs_select_office", {
      for: "select",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${roleIn("admin", "office")}`,
    }),
    // Zurückgehaltenen Lauf freigeben (Admin, GRANT nur auf status): nur `held` → `complete`.
    pgPolicy("import_runs_update_admin", {
      for: "update",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${roleIn("admin")} and ${t.status} = 'held'`,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.status} = 'complete'`,
    }),
    // Zurückgehaltenen Lauf verwerfen bzw. beim Freigeben den alten Schnappschuss ersetzen (Admin).
    pgPolicy("import_runs_delete_admin", {
      for: "delete",
      to: appUser,
      using: sql`${sameTenant(t.tenantId)} and ${roleIn("admin")} and ${t.status} <> 'receiving'`,
    }),
    // Übernahme-Job: vollständige Läufe lesen und als übernommen vermerken (GRANT nur auf applied_at).
    pgPolicy("import_runs_select_job", {
      for: "select",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.status} = 'complete'`,
    }),
    pgPolicy("import_runs_update_job", {
      for: "update",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.status} = 'complete'`,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.status} = 'complete'`,
    }),
    // Hinweis an Admins: zurückgehaltene Läufe sehen und „informiert“ vermerken (GRANT nur auf held_notified_at).
    // Die Zeilen eines zurückgehaltenen Laufs bleiben für den Job unsichtbar.
    pgPolicy("import_runs_select_held_job", {
      for: "select",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.status} = 'held'`,
    }),
    pgPolicy("import_runs_update_held_job", {
      for: "update",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and ${t.status} = 'held'`,
      withCheck: sql`${sameTenant(t.tenantId)} and ${t.status} = 'held' and ${t.appliedAt} is null`,
    }),
    // Provider-Übersicht (ADR 0033): Laufdaten im gewählten Betrieb lesen, nie die Zeilen selbst.
    pgPolicy("import_runs_select_operator", {
      for: "select",
      to: operatorService,
      using: sameTenant(t.tenantId),
    }),
    pgPolicy("import_runs_all_import_service", {
      for: "all",
      to: importService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
  ],
).enableRLS();

/** Zeilen eines Laufs, wie geprüft empfangen (Vertrag `@malerhub/shared/winworker-import`). */
export const importStagingRows = pgTable(
  "import_staging_rows",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    importRunId: uuid("import_run_id")
      .notNull()
      .references(() => importRuns.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.importRunId, t.externalId] }),
    index("import_staging_rows_tenant_idx").on(t.tenantId),
    // Kein Zugriff für app_user: enthält Namen von Mitarbeitenden/Kunden. Übernahme-Job liest nur
    // Zeilen vollständiger Läufe.
    pgPolicy("import_staging_rows_select_job", {
      for: "select",
      to: jobService,
      using: sql`${sameTenant(t.tenantId)} and exists (select 1 from import_runs r where r.id = ${t.importRunId} and r.status = 'complete')`,
    }),
    pgPolicy("import_staging_rows_all_import_service", {
      for: "all",
      to: importService,
      using: sameTenant(t.tenantId),
      withCheck: sameTenant(t.tenantId),
    }),
  ],
).enableRLS();
