/** Karte direkt auf `bg` (docs/design.md, „Karten“). Nicht für Karten in Karten. */
export const card = "rounded-xl border border-line bg-surface shadow-card";

/** Karte als Liste von Zeilen mit Trennlinien (Suche, Hilfe, Listen in Karten). */
export const cardList = `${card} flex flex-col divide-y divide-line overflow-hidden`;

/** Fokusrahmen für Links und Schalter ohne eigenen Baustein. */
export const focusRing =
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** Zeile in `cardList`: ganze Fläche anklickbar, Fokus nach innen (die Karte schneidet außen ab). */
export const cardRow =
  "flex min-h-16 items-center gap-4 px-4 py-3 hover:bg-surface-2 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-accent";

/** Einzelner Textlink als eigene Aktion: 48 px Touchfläche. */
export const actionLink = `inline-flex min-h-12 items-center self-start text-lg font-semibold text-accent underline underline-offset-4 ${focusRing}`;
