import { sql } from "drizzle-orm";
import { index, jsonb, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService, operatorService, roleIn } from "./_rls";
import { tenants } from "./tenants";

/**
 * Löschfrist des Audit-Logs (docs/privacy.md). Als SQL-Literal, weil Policies DDL sind
 * (keine Parameter möglich).
 */
export const AUDIT_LOG_RETENTION = "12 months";

/**
 * Wer hat wann was an sensiblen Daten angesehen oder geändert.
 * Nur anhängen (kein UPDATE/DELETE für app_user). `details` enthält IDs und
 * Feldnamen, niemals Inhalte personenbezogener Felder. Nach Ablauf der Frist löscht
 * der Aufräum-Job (job_service) die Einträge.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id"),
    action: text("action", { enum: ["view", "create", "update", "delete", "export"] }).notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_log_tenant_time_idx").on(t.tenantId, t.occurredAt),
    pgPolicy("audit_log_insert_own", {
      for: "insert",
      to: appUser,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and ${t.actorUserId} = ${currentUserId}`,
    }),
    // Betreiber: nur anhängen, ohne Personen-Bezug, mit eigener Betreiber-ID (ADR 0021). Kein Lesen.
    pgPolicy("audit_log_insert_operator", {
      for: "insert",
      to: operatorService,
      withCheck: sql`${t.tenantId} = ${currentTenantId} and ${t.actorUserId} is null and ${t.details}->>'operatorId' = ${currentUserId}::text`,
    }),
    pgPolicy("audit_log_select_admin", {
      for: "select",
      to: appUser,
      // Nur admin: keine personenbezogenen Auswertungen durch Vorgesetzte (Verhaltenskontrolle).
      using: sql`${t.tenantId} = ${currentTenantId} and ${roleIn("admin")}`,
    }),
    // Aufräum-Job: nur Einträge des eigenen Betriebs sehen und löschen, die älter als die Frist sind.
    ...(["select", "delete"] as const).map((op) =>
      pgPolicy(`audit_log_${op}_expired_job`, {
        for: op,
        to: jobService,
        using: sql`${t.tenantId} = ${currentTenantId} and ${t.occurredAt} < now() - interval '${sql.raw(AUDIT_LOG_RETENTION)}'`,
      }),
    ),
  ],
).enableRLS();
