/** Alle Betriebe rechnen in deutscher Zeit. Läuft in Browser und Server. */
export const TIME_ZONE = "Europe/Berlin";

const isoDay = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE });

/** Heutiges Datum (bzw. das von `now`) in Berlin als `JJJJ-MM-TT`. */
export const berlinDay = (now: Date = new Date()): string => isoDay.format(now);

const dayMonthYear = { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric" } as const;
const dateFormat = new Intl.DateTimeFormat("de-DE", dayMonthYear);
const dateTimeFormat = new Intl.DateTimeFormat("de-DE", {
  ...dayMonthYear,
  hour: "2-digit",
  minute: "2-digit",
});

/** Zeitpunkt als `TT.MM.JJJJ` in deutscher Zeit: das eine Datumsformat der App. */
export const formatDate = (date: Date): string => dateFormat.format(date);

/** Zeitpunkt als `TT.MM.JJJJ, HH:MM` in deutscher Zeit. */
export const formatDateTime = (date: Date): string => dateTimeFormat.format(date);
