import { can } from "@malerhub/auth";
import { type AppDatabase, reports, type TenantContext } from "@malerhub/db";
import { and, count, eq } from "drizzle-orm";
import { counted, type TodayTask } from "../today";
import { unseenReportCounts } from "./badge";

/**
 * Meldungen für „Heute“. Büro/Admin: offene Meldungen (mit neuen seit dem letzten Ansehen) als
 * Aufgabe. Geschäftsführung: dieselbe Zahl als Info. Baustelle: eigene offene Meldungen als Info.
 */
export async function reportsToday(db: AppDatabase, ctx: TenantContext): Promise<TodayTask[]> {
  return db.withTenant(ctx, async (tx) => {
    if (can(ctx, "reports.view")) {
      const [row] = await tx.select({ n: count() }).from(reports).where(eq(reports.status, "open"));
      const open = row?.n ?? 0;
      if (open === 0) return [];
      const manage = can(ctx, "reports.manage");
      const fresh = manage ? ((await unseenReportCounts(tx, [ctx.userId])).get(ctx.userId) ?? 0) : 0;
      return [
        {
          id: "reports-open",
          title: counted(open, "offene Meldung", "offene Meldungen"),
          detail: fresh > 0 ? `${fresh} neu seit dem letzten Ansehen` : undefined,
          href: "/meldungen/alle",
          kind: manage ? "action" : "info",
        },
      ];
    }
    const [row] = await tx
      .select({ n: count() })
      .from(reports)
      .where(and(eq(reports.status, "open"), eq(reports.createdBy, ctx.userId)));
    const mine = row?.n ?? 0;
    if (mine === 0) return [];
    return [
      {
        id: "reports-mine",
        title: `${counted(mine, "eigene Meldung", "eigene Meldungen")} in Bearbeitung`,
        detail: "Das Büro kümmert sich darum.",
        href: "/meldungen",
        kind: "info",
      },
    ];
  });
}
