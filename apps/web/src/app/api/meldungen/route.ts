import { randomUUID } from "node:crypto";
import { MODULE_ID, reportInput } from "@/modules/reports/domain";
import { createReport, isDuplicate, storagePrefix } from "@/modules/reports/service";
import { db } from "@/server/db";
import { triggerReportsRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { tenantModules } from "@/server/modules";
import { getCurrentUser } from "@/server/session";
import { fileStorage } from "@/server/storage";
import { checkUploadQuota, readPhotoUpload } from "@/server/uploads";

/**
 * Neue Meldung aus der Outbox (Text, optional ein Foto). Jede Person darf melden.
 * Wiederholungen (gleicher Idempotency-Key) werden mit 200 beantwortet und nicht doppelt gespeichert.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const { ctx } = user;
  if (!(await tenantModules(ctx)).includes(MODULE_ID)) return new Response(null, { status: 404 });

  const upload = await readPhotoUpload(request, ctx.userId, { optional: true });
  if (upload instanceof Response) return upload;
  const input = reportInput.safeParse(upload.fields);
  if (!input.success) return new Response(null, { status: 400 });

  if (await isDuplicate(db(), ctx, upload.idempotencyKey)) return Response.json({ stored: false });
  // Kontingent nur für Meldungen mit Foto, nicht für Wiederholungen (oben schon beantwortet).
  const limited = upload.file ? checkUploadQuota(ctx.userId) : null;
  if (limited) return limited;

  const storage = fileStorage();
  const photo = upload.file && {
    key: `${storagePrefix(ctx.tenantId)}${randomUUID()}.jpg`,
    byteSize: upload.file.length,
  };
  if (photo && upload.file) await storage.put(photo.key, upload.file, "image/jpeg");
  let result: Awaited<ReturnType<typeof createReport>>;
  try {
    result = await createReport(db(), ctx, { ...input.data, idempotencyKey: upload.idempotencyKey, photo });
  } catch (error) {
    if (photo) await storage.delete(photo.key).catch(() => {});
    throw error;
  }
  if (!result.created) {
    // Parallele Wiederholung war schneller.
    if (photo) await storage.delete(photo.key).catch(() => {});
    return Response.json({ stored: false });
  }
  publishAfterResponse(ctx.tenantId, "reports");
  await triggerReportsRun();
  return Response.json({ stored: true, withoutSite: result.withoutSite }, { status: 201 });
}
