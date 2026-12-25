import { can } from "@malerhub/auth";
import { type AppDatabase, importRuns, type TenantContext } from "@malerhub/db";
import { count, eq } from "drizzle-orm";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "@/modules/announcements/domain";
import { announcementsToday } from "@/modules/announcements/today";
import { MODULE_ID as LICENSE_MODULE } from "@/modules/license-check/domain";
import { licenseToday } from "@/modules/license-check/today";
import { MODULE_ID as REPORTS_MODULE } from "@/modules/reports/domain";
import { reportsToday } from "@/modules/reports/today";
import { counted, sortTasks, type TodayTask } from "@/modules/today";
import { MODULE_ID as TRAINING_MODULE } from "@/modules/training/domain";
import { trainingToday } from "@/modules/training/today";

/** Zurückgehaltene WinWorker-Stände warten auf Freigabe (nur Admin). */
async function importsToday(db: AppDatabase, ctx: TenantContext): Promise<TodayTask[]> {
  if (!can(ctx, "imports.manage")) return [];
  const [row] = await db.withTenant(ctx, (tx) =>
    tx.select({ n: count() }).from(importRuns).where(eq(importRuns.status, "held")),
  );
  const held = row?.n ?? 0;
  if (held === 0) return [];
  return [
    {
      id: "imports-held",
      area: "imports",
      title: `WinWorker: ${counted(held, "Stand wartet", "Stände warten")} auf Freigabe`,
      detail: "Viel kleiner als bisher, bitte prüfen.",
      href: "/verwaltung/importe",
      kind: "action",
    },
  ];
}

/** Alle Aufgaben für „Heute“ dieser Person, Aufgaben vor Infos. */
export async function todayTasks(
  db: AppDatabase,
  ctx: TenantContext,
  modules: readonly string[],
  now = new Date(),
): Promise<TodayTask[]> {
  const parts = await Promise.all([
    importsToday(db, ctx),
    modules.includes(LICENSE_MODULE) ? licenseToday(db, ctx, now) : [],
    modules.includes(TRAINING_MODULE) ? trainingToday(db, ctx, now) : [],
    modules.includes(REPORTS_MODULE) ? reportsToday(db, ctx) : [],
    modules.includes(ANNOUNCEMENTS_MODULE) ? announcementsToday(db, ctx) : [],
  ]);
  return sortTasks(parts.flat());
}
