import type { AppDatabase, TenantContext } from "@malerhub/db";
import { counted, type TodayTask } from "../today";
import { unseenAnnouncementCounts } from "./badge";

/** Neue Aushänge seit dem letzten Ansehen: für jede Person, nur für sich. */
export async function announcementsToday(db: AppDatabase, ctx: TenantContext): Promise<TodayTask[]> {
  const counts = await db.withTenant(ctx, (tx) => unseenAnnouncementCounts(tx, [ctx.userId]));
  const fresh = counts.get(ctx.userId) ?? 0;
  if (fresh === 0) return [];
  return [
    {
      id: "announcements-new",
      title: counted(fresh, "neuer Aushang", "neue Aushänge"),
      detail: "Infos vom Büro für alle.",
      href: "/aushaenge",
      kind: "action",
    },
  ];
}
