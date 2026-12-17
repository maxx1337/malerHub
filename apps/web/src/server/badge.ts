import "server-only";
import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { markReportsSeen, unseenReportCounts } from "@/modules/reports/badge";
import { MODULE_ID as REPORTS_MODULE } from "@/modules/reports/domain";
import { db } from "./db";
import { tenantModules } from "./modules";

/**
 * Zähler am App-Symbol (Badging API) für die angemeldete Person. Einzige Quelle ist der Server:
 * Push-Nachrichten tragen denselben Wert, die App setzt ihn beim Öffnen und Zurückkehren.
 * Heute: neue offene Meldungen für Personen, die Meldungen bearbeiten (Admin, Büro).
 */
export async function badgeCount(ctx: TenantContext): Promise<number> {
  if (!can(ctx, "reports.manage") || !(await tenantModules(ctx)).includes(REPORTS_MODULE)) return 0;
  const counts = await db().withTenant(ctx, (tx) => unseenReportCounts(tx, [ctx.userId]));
  return counts.get(ctx.userId) ?? 0;
}

/** Eingänge, die eine Seite als „angesehen“ markieren kann. */
export const INBOXES = ["reports"] as const;
export type Inbox = (typeof INBOXES)[number];

/** Person hat den Eingang angesehen: Zähler für diesen Eingang beginnt bei null. */
export async function markInboxSeen(ctx: TenantContext, inbox: Inbox): Promise<void> {
  if (inbox === "reports" && can(ctx, "reports.manage")) {
    await db().withTenant(ctx, (tx) => markReportsSeen(tx, ctx));
  }
}
