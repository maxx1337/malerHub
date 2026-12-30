import "server-only";
import { checkOutboxRequest } from "@/lib/outbox/server";
import { MAX_PHOTO_BYTES } from "@/lib/photo-normalize";
import { createRateLimiter } from "./rate-limit";

/**
 * Kontingent je Person für Uploads mit Foto (Meldungen und Führerschein zusammen): höchstens 60 in
 * 10 Minuten, damit Speicher und Datenverbrauch begrenzt bleiben. Reicht für einen Schwung wartender
 * Meldungen nach einem Tag ohne Netz. Gezählt wird erst, wenn ein Foto gespeichert werden soll: nicht
 * bei Meldungen ohne Foto, nicht bei Wiederholungen schon gespeicherter Uploads (Route prüft vorher).
 * Darüber 429 mit `Retry-After`; die Outbox pausiert dann und versucht es später erneut.
 * Im Speicher je App-Instanz (ADR 0008, eine Instanz).
 */
export const UPLOAD_LIMIT = { max: 60, windowMs: 10 * 60_000 };

export function createUploadQuota(now?: () => number) {
  const limiter = createRateLimiter({ ...UPLOAD_LIMIT, ...(now ? { now } : {}) });
  /** `null` = erlaubt, sonst fertige 429-Antwort. */
  return (userId: string): Response | null => {
    const retryAfter = limiter.hit(userId);
    return retryAfter === null
      ? null
      : new Response(null, { status: 429, headers: { "Retry-After": String(retryAfter) } });
  };
}

/** Kontingent der App (ein Zähler je Person über alle Foto-Endpunkte). */
export const checkUploadQuota = createUploadQuota();

/**
 * Gemeinsamer Baustein für Foto-Uploads aus der Outbox (nach der Anmeldung aufrufen):
 * Idempotency-Key und Besitzer prüfen, Formular lesen, Datei auf Typ und Größe prüfen.
 * Fehler kommen als fertige Antwort zurück (Statuscodes passend zur Outbox, siehe outbox.ts).
 * Grenze je Foto: `MAX_PHOTO_BYTES` (gleiche Zahl wie beim Neu-Erzeugen auf dem Handy).
 */
/** Ganzer Formular-Body: Foto plus etwas Platz für Textfelder und Multipart-Rahmen. */
const MAX_BODY_BYTES = MAX_PHOTO_BYTES + 64 * 1024;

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
  if (length > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  // Auch ohne (oder mit falschem) Content-Length nie mehr als die Grenze in den Speicher lesen.
  const body = await readCapped(request, MAX_BODY_BYTES);
  if (!body) return new Response(null, { status: 413 });

  let form: FormData;
  try {
    const contentType = request.headers.get("content-type") ?? "";
    form = await new Response(body as BodyInit, { headers: { "content-type": contentType } }).formData();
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

/** Body lesen, höchstens `max` Bytes; `null`, wenn er größer ist (Lesen wird abgebrochen). */
export async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
