import { sql } from "drizzle-orm";
import { check, index, pgPolicy, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/** Abschaltbare Push-Themen. Pflicht-Hinweise (z. B. Führerscheinkontrolle) sind bewusst nicht dabei. */
export const PUSH_TOPICS = [
  "reports-new",
  "reports-stale",
  "reports-done",
  "announcements",
  "site-plan",
  "license-submitted",
  "training-instruct",
  "imports-held",
] as const;
export type PushTopic = (typeof PUSH_TOPICS)[number];

/**
 * Push-Themen, die eine Person für sich abgeschaltet hat (Zeile vorhanden = aus). Gilt für alle
 * Geräte der Person. Nur die Person selbst sieht und ändert ihre Einstellungen; der Job-Dienst liest
 * sie beim Senden. Kein Zeitpunkt, keine Historie.
 */
export const pushMutes = pgTable(
  "push_mutes",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    topic: text("topic", { enum: PUSH_TOPICS }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => {
    const own = sql`${t.tenantId} = ${currentTenantId} and ${t.userId} = ${currentUserId}`;
    return [
      primaryKey({ columns: [t.userId, t.topic] }),
      index("push_mutes_tenant_idx").on(t.tenantId),
      check(
        "push_mutes_topic_ck",
        sql`${t.topic} in (${sql.raw(PUSH_TOPICS.map((p) => `'${p}'`).join(", "))})`,
      ),
      pgPolicy("push_mutes_select_own", { for: "select", to: appUser, using: own }),
      pgPolicy("push_mutes_insert_own", { for: "insert", to: appUser, withCheck: own }),
      pgPolicy("push_mutes_delete_own", { for: "delete", to: appUser, using: own }),
      pgPolicy("push_mutes_select_job", {
        for: "select",
        to: jobService,
        using: sql`${t.tenantId} = ${currentTenantId}`,
      }),
    ];
  },
).enableRLS();
