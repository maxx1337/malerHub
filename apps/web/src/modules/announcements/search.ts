import { type AppDatabase, announcements, type TenantContext } from "@malerhub/db";
import { desc, ilike, or, sql } from "drizzle-orm";
import { markdownToText } from "@/lib/markdown-text";
import { excerpt, likePattern, type SearchGroup } from "../search";
import { berlinDay, isCurrent } from "./domain";

/** Gültige Aushänge durchsuchen (Überschrift und Text). Abgelaufene findet niemand mehr. */
export async function searchAnnouncements(
  db: AppDatabase,
  ctx: TenantContext,
  query: string,
  limit: number,
  now = new Date(),
): Promise<SearchGroup> {
  const pattern = likePattern(query);
  const rows = await db.withTenant(ctx, (tx) =>
    tx
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        expiresOn: announcements.expiresOn,
      })
      .from(announcements)
      .where(
        or(
          ilike(announcements.title, pattern),
          ilike(announcements.body, pattern),
          // „am **Montag** frei“ auch mit „am Montag“ finden.
          ilike(sql`replace(${announcements.body}, '*', '')`, pattern),
        ),
      )
      .orderBy(desc(announcements.pinned), desc(announcements.createdAt))
      .limit(200),
  );
  const day = berlinDay(now);
  return {
    id: "announcements",
    title: "Aushänge",
    hits: rows
      .filter((r) => isCurrent(r.expiresOn, day))
      .slice(0, limit)
      .map((r) => ({
        id: r.id,
        title: r.title,
        detail: excerpt(markdownToText(r.body), query),
        href: `/aushaenge#aushang-${r.id}`,
      })),
  };
}
