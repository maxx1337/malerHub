/** Nur die Fehlerart fürs Log: Meldungen (z. B. von pg) können Werte und damit Personendaten enthalten. */
export const errorName = (error: unknown): string => (error instanceof Error ? error.name : "unbekannt");
