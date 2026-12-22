import { type AppDatabase, announcements, type TenantContext } from "@malerhub/db";
import { desc, ilike, or, sql } from "drizzle-orm";
import { plainText } from "@/lib/markdown";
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
          // „ab Montag“ findet auch „ab **Montag**“.
          ilike(sql`regexp_replace(${announcements.body}, '[*_]', '', 'g')`, pattern),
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
        detail: excerpt(plainText(r.body), query),
        href: `/aushaenge#aushang-${r.id}`,
      })),
  };
}
