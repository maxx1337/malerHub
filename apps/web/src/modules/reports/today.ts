import { can } from "@malerhub/auth";
import { type AppDatabase, reports, sites, type TenantContext, type TenantTx } from "@malerhub/db";
import { and, count, desc, eq } from "drizzle-orm";
import { counted, TODAY_PREVIEW, type TodayEntry, type TodayTask } from "../today";
import { unseenReportCounts } from "./badge";
import { KIND_LABEL } from "./domain";

/**
 * Die neuesten offenen Meldungen als Vorschau: nur Art und Baustelle. Text und Namen werden gar nicht
 * erst geladen, deshalb wird das Ansehen hier auch nicht protokolliert (anders als in der Liste).
 * `own`: nur eigene (zusätzlich zu RLS).
 */
async function preview(
  tx: TenantTx,
  own: string | null,
  href: (id: string) => string,
): Promise<TodayEntry[]> {
  const rows = await tx
    .select({ id: reports.id, kind: reports.kind, number: sites.number, name: sites.name })
    .from(reports)
    .leftJoin(sites, eq(sites.id, reports.siteId))
    .where(and(eq(reports.status, "open"), own ? eq(reports.createdBy, own) : undefined))
    .orderBy(desc(reports.createdAt))
    .limit(TODAY_PREVIEW);
  return rows.map((r) => ({
    id: r.id,
    title: KIND_LABEL[r.kind],
    detail: r.number !== null ? `${r.number} · ${r.name}` : "Ohne Baustelle",
    href: href(r.id),
    report: r.kind,
  }));
}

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
          area: "reports",
          title: counted(open, "offene Meldung", "offene Meldungen"),
          detail: fresh > 0 ? `${fresh} neu seit dem letzten Ansehen` : undefined,
          href: "/meldungen/alle",
          kind: manage ? "action" : "info",
          entries: await preview(tx, null, (id) => `/meldungen/alle?m=${id}`),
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
        area: "reports",
        title: `${counted(mine, "eigene Meldung", "eigene Meldungen")} in Bearbeitung`,
        detail: "Das Büro kümmert sich darum.",
        href: "/meldungen#meine",
        kind: "info",
        entries: await preview(tx, ctx.userId, (id) => `/meldungen#meldung-${id}`),
      },
    ];
  });
}
