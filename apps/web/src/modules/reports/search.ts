import { can } from "@malerhub/auth";
import { type AppDatabase, reports, sites, type TenantContext, writeAudit } from "@malerhub/db";
import { desc, eq, ilike, or } from "drizzle-orm";
import { excerpt, likePattern, type SearchGroup } from "../search";
import { KIND_LABEL } from "./domain";

/**
 * Meldungen durchsuchen: Text, Antwort des Büros, Baustellennummer und -name. Bewusst nicht nach der
 * meldenden Person (kein Filter nach Person). Baustelle findet per RLS nur eigene. Werden fremde
 * Meldungen angezeigt, wird das wie in der Liste protokolliert (nur Anzahl).
 */
export async function searchReports(
  db: AppDatabase,
  ctx: TenantContext,
  query: string,
  limit: number,
): Promise<SearchGroup> {
  const all = can(ctx, "reports.view");
  const pattern = likePattern(query);
  const rows = await db.withTenant(ctx, async (tx) => {
    const rows = await tx
      .select({
        id: reports.id,
        kind: reports.kind,
        text: reports.text,
        reply: reports.reply,
        status: reports.status,
        createdBy: reports.createdBy,
        siteNumber: sites.number,
      })
      .from(reports)
      .leftJoin(sites, eq(sites.id, reports.siteId))
      .where(
        or(
          ilike(reports.text, pattern),
          ilike(reports.reply, pattern),
          ilike(sites.number, pattern),
          ilike(sites.name, pattern),
        ),
      )
      .orderBy(desc(reports.createdAt))
      .limit(limit);
    const others = rows.filter((r) => r.createdBy !== ctx.userId).length;
    if (others > 0)
      await writeAudit(tx, { action: "view", entityType: "report", details: { count: others } });
    return rows;
  });
  return {
    id: "reports",
    title: "Meldungen",
    hits: rows.map((r) => {
      const list = all
        ? `/meldungen/alle?${r.status === "done" ? "erledigt=1&" : ""}m=${r.id}`
        : "/meldungen";
      const site = r.siteNumber ? `Baustelle ${r.siteNumber}` : "Ohne Baustelle";
      const status = r.status === "open" ? "offen" : "erledigt";
      const inReply =
        r.reply !== null && !r.text.toLocaleLowerCase("de-DE").includes(query.toLocaleLowerCase("de-DE"));
      return {
        id: r.id,
        title: `${KIND_LABEL[r.kind]} · ${site} · ${status}`,
        detail: excerpt(inReply && r.reply ? r.reply : r.text, query),
        href: `${list}#meldung-${r.id}`,
      };
    }),
    more: all && rows.length === limit ? { href: "/meldungen/alle", label: "Alle Meldungen" } : undefined,
  };
}
