/**
 * Vertrag zwischen Outbox (Handy) und Upload-Endpunkten (Server).
 * Jeder Upload ist `multipart/form-data` mit Textfeldern und (je nach Endpunkt Pflicht oder optional)
 * dem Feld `file`.
 */
/** Eindeutige ID des Uploads. Der Server muss sie speichern und Wiederholungen ignorieren (idempotent). */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/** Person, die das Foto aufgenommen hat. Passt sie nicht zur Sitzung, antwortet der Server mit 409. */
export const OUTBOX_OWNER_HEADER = "X-Outbox-Owner";
/** Browser-Ereignis nach jeder Änderung der Outbox (Anzeige aktualisieren, Senden anstoßen). */
export const OUTBOX_CHANGED = "malerhub:outbox";
