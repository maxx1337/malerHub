/**
 * Vertrag zwischen Outbox (Handy) und Upload-Endpunkten (Server).
 * Jeder Upload ist `multipart/form-data` mit Textfeldern und (je nach Endpunkt Pflicht oder optional)
 * dem Feld `file`.
 */
/** Eindeutige ID des Uploads. Der Server muss sie speichern und Wiederholungen ignorieren (idempotent). */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/**
 * Person, die das Foto aufgenommen hat. Passt sie nicht zur Sitzung, antwortet der Server mit 409.
 * Upload-Endpunkte dürfen 409 nur für „gehört zu einer anderen Anmeldung“ verwenden: Die Outbox
 * pausiert bei 409 das Senden, ohne den Eintrag zu ändern (andere Konflikte würden sonst nie fertig).
 */
export const OUTBOX_OWNER_HEADER = "X-Outbox-Owner";
/**
 * Fragt die angemeldete Person ab (`{ ownerId }`, ohne Anmeldung 401). Dieselbe ID prüft der
 * Server beim Upload; die Outbox sendet nur Einträge dieser Person.
 */
export const OUTBOX_OWNER_URL = "/api/outbox/owner";
/** Ziel für neue Meldungen (die Anzeige unterscheidet daran Meldungen von einzelnen Fotos). */
export const REPORT_UPLOAD_URL = "/api/meldungen";
/** Ziel für neue Aushänge mit Bild; mit `/<id>` für ein neues Bild am Aushang (nicht über die Outbox). */
export const ANNOUNCEMENT_UPLOAD_URL = "/api/aushaenge";
/** Browser-Ereignis nach jeder Änderung der Outbox (Anzeige aktualisieren, Senden anstoßen). */
export const OUTBOX_CHANGED = "malerhub:outbox";
