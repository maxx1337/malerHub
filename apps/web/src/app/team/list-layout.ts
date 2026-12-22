/**
 * Spalten der Teamliste. Ein Eintrag ist immer dasselbe DOM: am Handy eine Karte, ab `@tablet` eine Karte
 * mit zwei Bereichen, ab `@desktop` eine Zeile mit festen Spalten. Kopfzeile, Einträge und Skelett teilen
 * sich die Spalten. Ohne WinWorker-Daten bekommt der Zugang den Platz.
 */
export const rowColumns = {
  withEmployee:
    "@desktop:grid-cols-[minmax(0,30fr)_minmax(0,31fr)_minmax(0,33fr)_minmax(2.75rem,6fr)] @desktop:gap-x-4",
  accessOnly: "@desktop:grid-cols-[minmax(0,30fr)_minmax(0,64fr)_minmax(2.75rem,6fr)] @desktop:gap-x-4",
} as const;

/** Zeilenhöhe am Desktop: Platz für Status, Hinweis und Knopf; ohne Aktionen (Geschäftsführung) flacher. */
export const rowHeight = {
  actions: "@desktop:min-h-[9.375rem]",
  readOnly: "@desktop:min-h-24",
} as const;

/** Hülle der Liste: ab `@desktop` eine gemeinsame weiße Fläche, darunter einzelne Karten. */
export const listSurface = "@desktop:rounded-2xl @desktop:border @desktop:border-line @desktop:bg-surface";

/** Karte je Person, ab `@desktop` eine Zeile mit Trennlinie. */
export const rowSurface =
  "rounded-2xl border border-line bg-surface p-4 @tablet:p-5 @desktop:rounded-none @desktop:border-0 @desktop:bg-transparent @desktop:px-6 @desktop:py-5 @desktop:not-last:border-b";

export const listGap = "flex flex-col gap-3.5 @tablet:gap-4 @desktop:gap-0";
