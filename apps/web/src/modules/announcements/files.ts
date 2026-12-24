import { announcementFileDeletions, type TenantTx } from "@malerhub/db";
import { errorName } from "@/lib/error-name";
import type { FileStorage } from "@/server/storage/types";

/** Eigener Bereich je Betrieb, den der Job nach verwaisten Dateien durchsucht. */
export const storagePrefix = (tenantId: string) => `announcements/${tenantId}/`;

/** Dateien zum Löschen vormerken, in der Transaktion, die den Verweis entfernt. */
export async function queueFileDeletion(
  tx: TenantTx,
  tenantId: string,
  rows: { photoKey: string | null; thumbKey: string | null }[],
): Promise<string[]> {
  const keys = rows.flatMap((r) => [r.photoKey, r.thumbKey]).filter((key) => key !== null);
  if (keys.length > 0)
    await tx.insert(announcementFileDeletions).values(keys.map((storageKey) => ({ tenantId, storageKey })));
  return keys;
}

/** Dateien sofort löschen. Was nicht klappt, holt der Job nach. */
export async function deleteFiles(storage: FileStorage, keys: readonly string[]): Promise<void> {
  const results = await Promise.allSettled(keys.map((key) => storage.delete(key)));
  for (const r of results)
    if (r.status === "rejected")
      console.warn(`Aushänge: Bild nicht gelöscht, neuer Versuch folgt (${errorName(r.reason)})`);
}
