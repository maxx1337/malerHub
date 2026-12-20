import { sql } from "drizzle-orm";
import { check, index, pgPolicy, pgTable, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService } from "./_rls";
import { reports } from "./reports";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Persönliche Erinnerung „Erinnere mich in …“ an einen Eintrag (derzeit eine Meldung). Nur der
 * Zeitpunkt und das Ziel, keine Inhalte. Sie gehört der Person: nur sie sieht, setzt und löscht sie.
 * Der Job-Dienst liest fällige Erinnerungen, schickt den Push und löscht die Zeile (Datensparsamkeit,
 * docs/privacy.md). Mit der Meldung oder der Person verschwindet auch die Erinnerung (cascade).
 */
export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Ziel: Meldung. Spätere Ziele kommen als weitere Spalten (Check: genau ein Ziel). */
    reportId: uuid("report_id").references(() => reports.id, { onDelete: "cascade" }),
    remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => {
    const own = sql`${t.tenantId} = ${currentTenantId} and ${t.userId} = ${currentUserId}`;
    const inTenant = sql`${t.tenantId} = ${currentTenantId}`;
    return [
      unique("reminders_user_report_uq").on(t.userId, t.reportId),
      index("reminders_tenant_remind_idx").on(t.tenantId, t.remindAt),
      check("reminders_target_ck", sql`num_nonnulls(${t.reportId}) = 1`),
      pgPolicy("reminders_select_own", { for: "select", to: appUser, using: own }),
      // Anlegen nur für eine Meldung, die die Person sehen darf (die Unterabfrage unterliegt der RLS von `reports`).
      pgPolicy("reminders_insert_own", {
        for: "insert",
        to: appUser,
        withCheck: sql`${own} and exists (select 1 from reports r where r.id = ${t.reportId})`,
      }),
      pgPolicy("reminders_update_own", { for: "update", to: appUser, using: own, withCheck: own }),
      pgPolicy("reminders_delete_own", { for: "delete", to: appUser, using: own }),
      pgPolicy("reminders_select_job", { for: "select", to: jobService, using: inTenant }),
      pgPolicy("reminders_delete_job", { for: "delete", to: jobService, using: inTenant }),
    ];
  },
).enableRLS();
