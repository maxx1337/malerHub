/**
 * Vertrag zwischen Outbox (Handy) und Upload-Endpunkten (Server).
 * Jeder Upload ist `multipart/form-data` mit dem Feld `file` und optionalen Textfeldern.
 */
/** Eindeutige ID des Uploads. Der Server muss sie speichern und Wiederholungen ignorieren (idempotent). */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/** Person, die das Foto aufgenommen hat. Passt sie nicht zur Sitzung, antwortet der Server mit 409. */
export const OUTBOX_OWNER_HEADER = "X-Outbox-Owner";
/** Browser-Ereignis nach jeder Änderung der Outbox (Anzeige aktualisieren, Senden anstoßen). */
export const OUTBOX_CHANGED = "malerhub:outbox";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Für Upload-Endpunkte (nach `requireUser()`): Idempotency-Key lesen und prüfen, dass das Foto
 * von der angemeldeten Person stammt. Fehler als HTTP-Status (400 bzw. 409), sonst der Key.
 */
export function checkOutboxRequest(
  headers: Headers,
  userId: string,
): { idempotencyKey: string } | { status: 400 | 409 } {
  const idempotencyKey = headers.get(IDEMPOTENCY_HEADER) ?? "";
  if (!UUID_RE.test(idempotencyKey)) return { status: 400 };
  if (headers.get(OUTBOX_OWNER_HEADER) !== userId) return { status: 409 };
  return { idempotencyKey };
}
