import { type AppDatabase, type TenantContext, type TenantTx, tenants } from "@malerhub/db";
import { eq } from "drizzle-orm";
import { enabledModuleIds } from "@/modules/registry";

/**
 * Modulschalter in der Use-Case-Schicht (B2). Seiten und Routen prüfen ihn weiter vorab
 * (`requireModule`, 404). Die Service-Funktionen eines Moduls prüfen ihn zusätzlich selbst, damit ein
 * weiterer Zugang (z. B. MCP, ADR 0023) ein ausgeschaltetes Modul nicht nutzen kann.
 */

export class ModuleDisabledError extends Error {
  constructor(readonly moduleId: string) {
    super(`Modul ${moduleId} ist für diesen Betrieb ausgeschaltet.`);
    this.name = "ModuleDisabledError";
  }
}

/** Wirft `ModuleDisabledError`, wenn das Modul im Betrieb aus `ctx` nicht eingeschaltet ist. */
export async function assertModuleEnabled(tx: TenantTx, ctx: TenantContext, moduleId: string): Promise<void> {
  const [row] = await tx
    .select({ settings: tenants.settings })
    .from(tenants)
    .where(eq(tenants.id, ctx.tenantId));
  if (!enabledModuleIds(row?.settings).includes(moduleId)) throw new ModuleDisabledError(moduleId);
}

/** Wie `db.withTenant`, prüft aber vorher in derselben Transaktion den Modulschalter. */
export function withModule<T>(
  db: AppDatabase,
  ctx: TenantContext,
  moduleId: string,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  return db.withTenant(ctx, async (tx) => {
    await assertModuleEnabled(tx, ctx, moduleId);
    return fn(tx);
  });
}
