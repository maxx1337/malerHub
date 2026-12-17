import { sql } from "drizzle-orm";
import { index, pgPolicy, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { appUser, currentTenantId, currentUserId, jobService } from "./_rls";
import { tenants } from "./tenants";
import { users } from "./users";

/**
 * Wann hat eine Person einen Eingang (z. B. „reports“ = Meldungen) zuletzt angesehen?
 * Grundlage für den Zähler am App-Symbol (Badge): neu ist, was danach kam. Nur ein Zeitpunkt
 * pro Person und Eingang, keine Historie (keine Auswertung, wer wann was gelesen hat).
 * Jede Person sieht und setzt nur den eigenen Zeitpunkt; der Job-Dienst liest ihn für den Push-Zähler.
 */
export const inboxReads = pgTable(
  "inbox_reads",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    inbox: text("inbox").notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => {
    const own = sql`${t.tenantId} = ${currentTenantId} and ${t.userId} = ${currentUserId}`;
    return [
      primaryKey({ columns: [t.userId, t.inbox] }),
      index("inbox_reads_tenant_idx").on(t.tenantId),
      pgPolicy("inbox_reads_select_own", { for: "select", to: appUser, using: own }),
      pgPolicy("inbox_reads_insert_own", { for: "insert", to: appUser, withCheck: own }),
      pgPolicy("inbox_reads_update_own", { for: "update", to: appUser, using: own, withCheck: own }),
      pgPolicy("inbox_reads_select_job", {
        for: "select",
        to: jobService,
        using: sql`${t.tenantId} = ${currentTenantId}`,
      }),
    ];
  },
).enableRLS();
