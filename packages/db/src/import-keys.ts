import { generateImportKey } from "@malerhub/shared/import-key";
import { and, eq, isNull } from "drizzle-orm";
import { auditLog, importApiKeys, tenants } from "./schema";
import type { AnyDatabase } from "./types";

/**
 * API-Schlüssel für den WinWorker-Sync (Owner-Verbindung, Betreiber-Werkzeuge).
 * Gespeichert wird nur der Hash; der Schlüssel selbst wird genau einmal zurückgegeben.
 */
export async function createImportKey(db: AnyDatabase, tenantId: string, name: string): Promise<string> {
  const { key, keyHash, keyPrefix } = generateImportKey();
  await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(importApiKeys)
      .values({ tenantId, name, keyHash, keyPrefix })
      .returning({ id: importApiKeys.id });
    await tx.insert(auditLog).values({
      tenantId,
      actorUserId: null,
      action: "create",
      entityType: "import_api_key",
      entityId: created?.id ?? null,
      details: { by: "operator" },
    });
  });
  return key;
}

/** Gültige Schlüssel eines Betriebs mit diesem Präfix bzw. Namen widerrufen. */
export async function revokeImportKeys(
  db: AnyDatabase,
  tenantId: string,
  filter: { keyPrefix: string } | { name: string },
): Promise<number> {
  const match =
    "keyPrefix" in filter
      ? eq(importApiKeys.keyPrefix, filter.keyPrefix)
      : eq(importApiKeys.name, filter.name);
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(importApiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(importApiKeys.tenantId, tenantId), match, isNull(importApiKeys.revokedAt)))
      .returning({ id: importApiKeys.id });
    for (const r of rows) {
      await tx.insert(auditLog).values({
        tenantId,
        actorUserId: null,
        action: "update",
        entityType: "import_api_key",
        entityId: r.id,
        details: { revoked: true, by: "operator" },
      });
    }
    return rows.length;
  });
}

export const DEV_SYNC_KEY_NAME = "Dev-Sync (lokal)";

/**
 * Nur Entwicklung (`pnpm dev --sync`, `pnpm dev:sync`): frischer Schlüssel für einen Betrieb, frühere
 * Dev-Schlüssel werden widerrufen. Kein fester Schlüssel im Repo.
 */
export async function createDevImportKey(db: AnyDatabase, tenantSlug: string): Promise<string> {
  const [tenant] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, tenantSlug));
  if (!tenant) throw new Error(`Betrieb ${tenantSlug} nicht gefunden.`);
  await revokeImportKeys(db, tenant.id, { name: DEV_SYNC_KEY_NAME });
  return createImportKey(db, tenant.id, DEV_SYNC_KEY_NAME);
}
