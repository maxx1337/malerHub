import "server-only";
import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { cache } from "react";
import type { ShellItem } from "@/components/app-shell";
import { MODULE_ID as REPORTS } from "@/modules/reports/domain";
import { openReportCount } from "@/modules/reports/office-view";
import { db } from "./db";
import { tenantModules } from "./modules";
import { navItems } from "./nav";

/** Offene Meldungen für die Seitenleiste; einmal pro Anfrage (Skelett und Seite haben je einen Rahmen). */
const openReports = cache(async (ctx: TenantContext): Promise<number | undefined> => {
  if (!can(ctx, "reports.view") || !(await tenantModules(ctx)).includes(REPORTS)) return undefined;
  return openReportCount(db(), ctx);
});

/** Einträge des App-Rahmens: Navigation und die Zahl offener Meldungen (nur mit Recht, alle zu sehen). */
export async function shellItems(ctx: TenantContext): Promise<ShellItem[]> {
  const [items, open] = await Promise.all([navItems(ctx), openReports(ctx)]);
  return items.map((item) => (item.match === "/meldungen" ? { ...item, count: open } : item));
}
