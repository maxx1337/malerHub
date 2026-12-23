/** Alle Betriebe rechnen in deutscher Zeit. Läuft in Browser und Server. */
export const TIME_ZONE = "Europe/Berlin";

const isoDay = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE });

/** Heutiges Datum (bzw. das von `now`) in Berlin als `JJJJ-MM-TT`. */
export const berlinDay = (now: Date = new Date()): string => isoDay.format(now);
