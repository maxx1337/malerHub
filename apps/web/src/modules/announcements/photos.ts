import { randomUUID } from "node:crypto";
import type { AppDatabase, TenantContext } from "@malerhub/db";
import type { JpegImages } from "@/server/jpeg-upload";
import type { FileStorage } from "@/server/storage/types";
import { deleteFiles, storagePrefix } from "./files";
import { isPhotoReferenced, type SaveResult, type StoredPhoto } from "./service";

/**
 * Bild und Vorschau unter neuen Schlüsseln ablegen und `save` ausführen. Übernimmt `save` sie nicht
 * (Fehler, Konflikt, Wiederholung), werden genau diese Dateien wieder entfernt.
 */
export async function withStoredPhoto<T extends { stored: boolean }>(
  { db, storage }: { db: AppDatabase; storage: FileStorage },
  ctx: TenantContext,
  images: JpegImages,
  save: (photo: StoredPhoto) => Promise<SaveResult<T>>,
): Promise<SaveResult<T>> {
  const base = `${storagePrefix(ctx.tenantId)}${randomUUID()}`;
  const photo: StoredPhoto = {
    key: `${base}/bild.jpg`,
    thumbKey: `${base}/vorschau.jpg`,
    byteSize: images.photo.length,
  };
  const discard = () => deleteFiles(storage, [photo.key, photo.thumbKey]);
  let result: SaveResult<T>;
  try {
    await storage.put(photo.key, images.photo, "image/jpeg");
    await storage.put(photo.thumbKey, images.thumb, "image/jpeg");
    result = await save(photo);
  } catch (error) {
    // Vielleicht ist die Transaktion trotzdem durchgegangen (Verbindung beim Commit verloren): erst
    // nachsehen. Geht auch das nicht, räumt der Job die Dateien später auf.
    const referenced = await isPhotoReferenced(db, ctx, photo.key).catch(() => true);
    if (!referenced) await discard();
    throw error;
  }
  if (!result.ok || !result.data.stored) await discard();
  return result;
}
