import type { AppDatabase, TenantContext } from "@malerhub/db";
import { counted, TODAY_PREVIEW, type TodayTask } from "../today";
import { unseenAnnouncementCounts } from "./badge";
import { listAnnouncements } from "./service";

/** Neue Aushänge seit dem letzten Ansehen: für jede Person, nur für sich. Vorschau: Titel, angeheftete zuerst. */
export async function announcementsToday(db: AppDatabase, ctx: TenantContext): Promise<TodayTask[]> {
  const counts = await db.withTenant(ctx, (tx) => unseenAnnouncementCounts(tx, [ctx.userId]));
  const fresh = counts.get(ctx.userId) ?? 0;
  if (fresh === 0) return [];
  const news = (await listAnnouncements(db, ctx)).filter((a) => a.isNew).slice(0, TODAY_PREVIEW);
  return [
    {
      id: "announcements-new",
      area: "announcements",
      title: counted(fresh, "neuer Aushang", "neue Aushänge"),
      detail: "Infos vom Büro für alle.",
      href: "/aushaenge",
      kind: "action",
      entries: news.map((a) => ({ id: a.id, title: a.title, href: "/aushaenge", pinned: a.pinned })),
    },
  ];
}
