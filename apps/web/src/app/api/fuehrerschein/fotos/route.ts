import { randomUUID } from "node:crypto";
import { MODULE_ID, photoInput } from "@/modules/license-check/domain";
import { storagePrefix } from "@/modules/license-check/jobs";
import { licensePhotoStore } from "@/modules/license-check/photo-store";
import { photoUploadTarget, purgeDiscardedPhotos, recordPhoto } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { serverEnv } from "@/server/env";
import { triggerLicenseCheckRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { tenantModules } from "@/server/modules";
import { getCurrentUser } from "@/server/session";
import { fileStorage } from "@/server/storage";
import { checkUploadQuota, readPhotoUpload } from "@/server/uploads";

/**
 * Führerscheinfoto aus der Outbox (Vorder- oder Rückseite der eigenen, offenen Kontrolle).
 * Wiederholungen (gleicher Idempotency-Key) und Fotos für nicht mehr offene Kontrollen werden mit
 * 200 beantwortet und nicht gespeichert, damit die Outbox sie verwirft.
 * Ohne `DATA_ENCRYPTION_KEY` 503: nie unverschlüsselt speichern, die Outbox versucht es später erneut.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const { ctx } = user;
  if (!(await tenantModules(ctx)).includes(MODULE_ID)) return new Response(null, { status: 404 });

  const upload = await readPhotoUpload(request, ctx.userId);
  if (upload instanceof Response) return upload;
  const input = photoInput.safeParse(upload.fields);
  if (!input.success) return new Response(null, { status: 400 });
  const { checkId, side } = input.data;

  const target = await photoUploadTarget(db(), ctx, checkId, upload.idempotencyKey);
  if (target !== "ok") return Response.json({ stored: false, reason: target });
  const limited = checkUploadQuota(ctx.userId);
  if (limited) return limited;

  const storage = fileStorage();
  const photos = licensePhotoStore(storage, serverEnv().DATA_ENCRYPTION_KEY);
  if (!photos) {
    console.error("Führerscheinfoto abgelehnt: DATA_ENCRYPTION_KEY fehlt");
    return Response.json({ stored: false, reason: "no-encryption-key" }, { status: 503 });
  }
  const storageKey = `${storagePrefix(ctx.tenantId)}${checkId}/${randomUUID()}.jpg`;
  await photos.put(ctx.tenantId, storageKey, upload.file);
  let result: Awaited<ReturnType<typeof recordPhoto>>;
  try {
    result = await recordPhoto(db(), ctx, {
      checkId,
      side,
      idempotencyKey: upload.idempotencyKey,
      storageKey,
      byteSize: upload.file.length,
    });
  } catch (error) {
    await storage.delete(storageKey).catch(() => {});
    throw error;
  }
  if (result.target !== "ok") {
    await storage.delete(storageKey).catch(() => {});
    return Response.json({ stored: false, reason: result.target });
  }
  await purgeDiscardedPhotos(db(), ctx, storage, result.discardedKeys);
  publishAfterResponse(ctx.tenantId, "license-check");
  if (result.submitted) await triggerLicenseCheckRun();
  return Response.json({ stored: true }, { status: 201 });
}
