import { openPhoto, sealPhoto } from "@malerhub/shared/photo-crypto";
import type { FileStorage } from "@/server/storage/types";

/**
 * Führerscheinfotos liegen nur verschlüsselt im Speicher (lokal und S3). Jedes Speichern und Lesen
 * geht hier durch; ohne `DATA_ENCRYPTION_KEY` wird nichts gespeichert.
 */
export function licensePhotoStore(storage: FileStorage, dataEncryptionKey: string | undefined) {
  if (!dataEncryptionKey) return null;
  return {
    put: (tenantId: string, storageKey: string, data: Uint8Array) =>
      storage.put(
        storageKey,
        sealPhoto(data, { dataEncryptionKey, tenantId, storageKey }),
        "application/octet-stream",
      ),
    /** `null`, wenn die Datei fehlt oder sich nicht öffnen lässt. */
    async get(tenantId: string, storageKey: string): Promise<Uint8Array | null> {
      const sealed = await storage.get(storageKey);
      if (!sealed) return null;
      try {
        return openPhoto(sealed, { dataEncryptionKey, tenantId, storageKey });
      } catch {
        // Ohne IDs und Pfade: keine Personendaten in Logs.
        console.error("Führerscheinfoto nicht entschlüsselbar (DATA_ENCRYPTION_KEY prüfen)");
        return null;
      }
    },
  };
}
