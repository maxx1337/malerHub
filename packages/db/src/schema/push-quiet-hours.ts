import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgPolicy, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/** Ruhezeit ohne eigene Einstellung: 20:00 bis 06:00 Uhr und am Wochenende (deutsche Zeit). */
export const DEFAULT_QUIET_HOURS = { enabled: true, startMinute: 20 * 60, endMinute: 6 * 60, weekends: true };

/**
 * Ruhezeiten für Benachrichtigungen je Person (ADR 0029). Keine Zeile = Standard. In der Ruhezeit
 * hält der Job Pushes zurück (`held_at`, nur „seit wann etwas wartet“) und schickt danach einen
 * Sammel-Hinweis. Nur die Person selbst sieht und ändert ihre Einstellung; der Job-Dienst liest sie
 * und setzt `held_at`. Keine Historie.
 */
export const pushQuietHours = pgTable(
  "push_quiet_hours",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(DEFAULT_QUIET_HOURS.enabled),
    /** Beginn und Ende in Minuten nach Mitternacht (deutsche Zeit); Ende vor Beginn = über Nacht. */
    startMinute: integer("start_minute").notNull().default(DEFAULT_QUIET_HOURS.startMinute),
    endMinute: integer("end_minute").notNull().default(DEFAULT_QUIET_HOURS.endMinute),
    weekends: boolean("weekends").notNull().default(DEFAULT_QUIET_HOURS.weekends),
    heldAt: timestamp("held_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => {
    const own = sql`${t.tenantId} = ${currentTenantId} and ${t.userId} = ${currentUserId}`;
    const tenant = sql`${t.tenantId} = ${currentTenantId}`;
    return [
      index("push_quiet_hours_tenant_idx").on(t.tenantId),
      check(
        "push_quiet_hours_minutes_ck",
        sql`${t.startMinute} between 0 and 1439 and ${t.endMinute} between 0 and 1439`,
      ),
      pgPolicy("push_quiet_hours_select_own", { for: "select", to: appUser, using: own }),
      // Anlegen nur ohne zurückgehaltene Hinweise (die setzt nur der Job).
      pgPolicy("push_quiet_hours_insert_own", {
        for: "insert",
        to: appUser,
        withCheck: sql`${own} and ${t.heldAt} is null`,
      }),
      pgPolicy("push_quiet_hours_update_own", { for: "update", to: appUser, using: own, withCheck: own }),
      pgPolicy("push_quiet_hours_select_job", { for: "select", to: jobService, using: tenant }),
      pgPolicy("push_quiet_hours_insert_job", {
        for: "insert",
        to: jobService,
        withCheck: sql`${tenant} and exists (select 1 from users u where u.id = ${t.userId} and u.tenant_id = ${currentTenantId})`,
      }),
      pgPolicy("push_quiet_hours_update_job", {
        for: "update",
        to: jobService,
        using: tenant,
        withCheck: tenant,
      }),
    ];
  },
).enableRLS();
