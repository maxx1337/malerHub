import "server-only";
import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { markAnnouncementsSeen } from "@/modules/announcements/badge";
import { badgeCounts } from "@/modules/badge-counts";
import { markReportsSeen } from "@/modules/reports/badge";
import { db } from "./db";
import { tenantModules } from "./modules";

/**
 * Zähler am App-Symbol (Badging API) für die angemeldete Person. Einzige Quelle ist der Server:
 * Push-Nachrichten tragen denselben Wert (`badgeCounts`), die App setzt ihn beim Öffnen und Zurückkehren.
 * Heute: neue offene Meldungen (Admin, Büro) und neue Aushänge (alle).
 */
export async function badgeCount(ctx: TenantContext): Promise<number> {
  const modules = await tenantModules(ctx);
  const counts = await db().withTenant(ctx, (tx) =>
    badgeCounts(tx, [{ id: ctx.userId, role: ctx.role }], modules),
  );
  return counts.get(ctx.userId) ?? 0;
}

/** Eingänge, die eine Seite als „angesehen“ markieren kann. */
export const INBOXES = ["reports", "announcements"] as const;
export type Inbox = (typeof INBOXES)[number];

/** Person hat den Eingang angesehen: Zähler für diesen Eingang beginnt bei null. */
export async function markInboxSeen(ctx: TenantContext, inbox: Inbox): Promise<void> {
  if (inbox === "reports" && can(ctx, "reports.manage")) {
    await db().withTenant(ctx, (tx) => markReportsSeen(tx, ctx));
  }
  if (inbox === "announcements") {
    await db().withTenant(ctx, (tx) => markAnnouncementsSeen(tx, ctx));
  }
}
