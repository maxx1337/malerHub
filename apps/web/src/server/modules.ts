import "server-only";
import { type TenantContext, tenants } from "@malerhub/db";
import { notFound } from "next/navigation";
import { cache } from "react";
import { enabledModuleIds } from "@/modules/registry";
import { db } from "./db";

/** Eingeschaltete Module des Betriebs (einmal pro Anfrage). */
export const tenantModules = cache(async (ctx: TenantContext): Promise<string[]> => {
  const [row] = await db().withTenant(ctx, (tx) => tx.select({ settings: tenants.settings }).from(tenants));
  return enabledModuleIds(row?.settings);
});

/** Seite/Route eines Moduls: ist es im Betrieb aus, gibt es die Seite nicht (404). */
export async function requireModule(ctx: TenantContext, moduleId: string): Promise<void> {
  if (!(await tenantModules(ctx)).includes(moduleId)) notFound();
}
