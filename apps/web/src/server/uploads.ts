import "server-only";
import { checkOutboxRequest } from "@/lib/outbox/server";

/**
 * Gemeinsamer Baustein für Foto-Uploads aus der Outbox (nach der Anmeldung aufrufen):
 * Idempotency-Key und Besitzer prüfen, Formular lesen, Datei auf Typ und Größe prüfen.
 * Fehler kommen als fertige Antwort zurück (Statuscodes passend zur Outbox, siehe outbox.ts).
 */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export interface OutboxUpload<File = Uint8Array> {
  idempotencyKey: string;
  fields: Record<string, string>;
  file: File;
}

const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export function readPhotoUpload(request: Request, userId: string): Promise<OutboxUpload | Response>;
/** Mit `{ optional: true }`: Upload ohne Foto ist erlaubt (`file` ist dann `null`). */
export function readPhotoUpload(
  request: Request,
  userId: string,
  opts: { optional: true },
): Promise<OutboxUpload<Uint8Array | null> | Response>;
export async function readPhotoUpload(
  request: Request,
  userId: string,
  opts: { optional?: boolean } = {},
): Promise<OutboxUpload<Uint8Array | null> | Response> {
  const checked = checkOutboxRequest(request.headers, userId);
  if ("status" in checked) return new Response(null, { status: checked.status });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_PHOTO_BYTES + 64 * 1024) return new Response(null, { status: 413 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return new Response(null, { status: 400 });
  }
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === "string") fields[key] = value;

  const file = form.get("file");
  if (file === null && opts.optional) return { idempotencyKey: checked.idempotencyKey, fields, file: null };
  if (!(file instanceof Blob) || file.size === 0) return new Response(null, { status: 400 });
  if (file.size > MAX_PHOTO_BYTES) return new Response(null, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Nur JPEG aus der App-Kamera (neu erzeugt, ohne EXIF), keine anderen Formate.
  if (!isJpeg(bytes)) return new Response(null, { status: 415 });
  return { idempotencyKey: checked.idempotencyKey, fields, file: bytes };
}
