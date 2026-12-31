import "server-only";
import { can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { db } from "@/server/db";
import { rebuildJpeg } from "@/server/jpeg-upload";
import { publishAfterResponse } from "@/server/live";
import { tenantModules } from "@/server/modules";
import { getCurrentUser } from "@/server/session";
import { fileStorage } from "@/server/storage";
import { checkUploadQuota, readPhotoUpload } from "@/server/uploads";
import { fieldsToInput, MODULE_ID } from "./domain";
import { withStoredPhoto } from "./photos";
import { isProcessed, type PhotoUpload, type SaveResult } from "./service";

interface UploadRequest {
  ctx: TenantContext;
  fields: Record<string, string>;
  input: ReturnType<typeof fieldsToInput>;
  upload: PhotoUpload;
}

/** 409 bleibt dem Kontowechsel vorbehalten (`outbox/protocol.ts`), ein Konflikt ist 412. */
const FAILURE_STATUS = { invalid: 400, gone: 404, conflict: 412 } as const;

/**
 * Gemeinsamer Weg für Uploads mit Bild (neuer Aushang, neues Bild am Aushang): Anmeldung, Modul,
 * Recht, Upload-Vertrag, Wiederholung, Kontingent, Bild neu erzeugen, speichern.
 * `stored: false` in der Antwort heißt: schon früher verarbeitet, nichts geändert.
 */
export async function handlePhotoUpload<T extends { stored: boolean }>(
  request: Request,
  save: (request: UploadRequest) => Promise<SaveResult<T>>,
  onStored: (data: T, fields: UploadRequest["fields"]) => Promise<void>,
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const { ctx } = user;
  if (!(await tenantModules(ctx)).includes(MODULE_ID)) return new Response(null, { status: 404 });
  if (!can(ctx, "announcements.manage")) return new Response(null, { status: 403 });

  const body = await readPhotoUpload(request, ctx.userId);
  if (body instanceof Response) return body;
  const { idempotencyKey, fields } = body;
  if (await isProcessed(db(), ctx, idempotencyKey)) return Response.json({ stored: false });
  const limited = checkUploadQuota(ctx.userId);
  if (limited) return limited;
  const images = await rebuildJpeg(body.file);
  if (typeof images === "number") return new Response(null, { status: images });

  const result = await withStoredPhoto({ db: db(), storage: fileStorage() }, ctx, images, (photo) =>
    save({ ctx, fields, input: fieldsToInput((name) => fields[name]), upload: { idempotencyKey, photo } }),
  );
  if (!result.ok)
    return Response.json({ message: result.message }, { status: FAILURE_STATUS[result.reason] });
  if (!result.data.stored) return Response.json({ stored: false });
  await onStored(result.data, fields);
  publishAfterResponse(ctx.tenantId, "announcements");
  return Response.json({ stored: true }, { status: 201 });
}
