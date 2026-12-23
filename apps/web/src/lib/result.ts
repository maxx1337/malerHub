/** Ergebnis eines Anwendungsfalls mit Daten; Fehler mit Meldung für die Oberfläche. */
export type Result<T = undefined> = { ok: true; data: T } | { ok: false; message: string };

/** Ergebnis ohne Daten. */
export type Outcome = { ok: true } | { ok: false; message: string };
