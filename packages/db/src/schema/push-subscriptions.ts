import { sql } from "drizzle-orm";
import { index, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Web-Push-Abos (ein Eintrag pro Gerät und Person). Bewusst minimal: nur, was zum
 * Senden nötig ist (Endpunkt des Push-Dienstes und Schlüssel), keine Gerätekennung.
 * Jede Person sieht und verwaltet nur ihre eigenen Abos – auch Admins sehen keine fremden.
 * Benachrichtigungen an andere Personen sendet nur der Job-Dienst (`job_service`, ADR 0018).
 * Gelöscht beim Ausschalten/Abmelden, wenn der Push-Dienst das Abo ablehnt (404/410)
 * und mit der Person.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => {
    const own = sql`${t.tenantId} = ${currentTenantId} and ${t.userId} = ${currentUserId}`;
    return [
      index("push_subscriptions_tenant_user_idx").on(t.tenantId, t.userId),
      pgPolicy("push_subscriptions_select_own", { for: "select", to: appUser, using: own }),
      pgPolicy("push_subscriptions_insert_own", { for: "insert", to: appUser, withCheck: own }),
      pgPolicy("push_subscriptions_delete_own", { for: "delete", to: appUser, using: own }),
      // Job-Dienst: an Personen im Betrieb senden und abgelaufene Abos bzw. Abos gesperrter Personen löschen.
      pgPolicy("push_subscriptions_select_job", {
        for: "select",
        to: jobService,
        using: sql`${t.tenantId} = ${currentTenantId}`,
      }),
      pgPolicy("push_subscriptions_delete_job", {
        for: "delete",
        to: jobService,
        using: sql`${t.tenantId} = ${currentTenantId}`,
      }),
    ];
  },
).enableRLS();
