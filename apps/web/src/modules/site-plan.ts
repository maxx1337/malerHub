/**
 * Reine Hilfen für die Ansichten „Heute auf der Baustelle“, „Meine Woche“ und die Baustellenseite
 * (Tage in deutscher Zeit, Navigationslink, Telefonlink, Mengen, Gruppierung der Leistungen).
 */

const TIME_ZONE = "Europe/Berlin";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Heutiger Kalendertag in deutscher Zeit (`YYYY-MM-DD`). */
export function berlinToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE }).format(now);
}

/** Tag plus n Tage (`YYYY-MM-DD`, ohne Zeitzonenfehler). */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

const headingFormat = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** „Heute, Montag 21. Dezember“, „Morgen, …“ oder „Mittwoch 23. Dezember“. */
export function dayHeading(day: string, today: string): string {
  const text = headingFormat.format(new Date(`${day}T12:00:00Z`)).replace(",", "");
  if (day === today) return `Heute, ${text}`;
  if (day === addDays(today, 1)) return `Morgen, ${text}`;
  return text;
}

export interface DayGroup<T> {
  day: string;
  items: T[];
}

/**
 * Einteilungen nach Tagen gruppieren: nur Tage mit Einträgen im Zeitraum, aufsteigend. Eine mehrtägige
 * Einteilung erscheint an jedem ihrer Tage. Der heutige Tag steht immer an erster Stelle (auch leer).
 */
export function groupByDay<T extends { startDate: string; endDate: string }>(
  items: T[],
  range: { from: string; to: string },
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    const onDay = items.filter((i) => i.startDate <= day && i.endDate >= day);
    if (onDay.length > 0 || day === range.from) groups.push({ day, items: onDay });
  }
  return groups;
}

/** Link zur Routenplanung, nur mit Straße (ohne Straße sieht die Person bewusst keine genaue Adresse). */
export function navigationUrl(address: {
  street: string | null;
  postalCode: string | null;
  city: string | null;
}): string | null {
  if (!address.street) return null;
  const destination = [address.street, [address.postalCode, address.city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

/** `tel:`-Link aus einer Telefonnummer (nur Ziffern und führendes Plus), `null` ohne Ziffern. */
export function telHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return /\d/.test(digits) ? `tel:${digits}` : null;
}

const quantityFormat = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });

/** „12,5 m²“, „3 Stk“; nur Menge oder nur Einheit sind erlaubt, nichts davon ergibt `null`. */
export function formatQuantity(quantity: number | null, unit: string | null): string | null {
  const parts = [quantity === null ? null : quantityFormat.format(quantity), unit?.trim() || null].filter(
    (p): p is string => p !== null,
  );
  return parts.length > 0 ? parts.join(" ") : null;
}

export interface TitleGroup<T> {
  /** `null` = Leistungen ohne Titel. */
  title: string | null;
  items: T[];
}

/** Leistungen nach Titel gruppieren; die Reihenfolge des Belegs bleibt erhalten (aufeinanderfolgende gleiche Titel). */
export function groupByTitle<T extends { title: string | null }>(items: T[]): TitleGroup<T>[] {
  const groups: TitleGroup<T>[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.title === item.title) last.items.push(item);
    else groups.push({ title: item.title, items: [item] });
  }
  return groups;
}

/** Adresse des Material-„fehlt“-Knopfs: Meldung vorbefüllt mit Baustelle, Art und Artikel. */
export function missingMaterialHref(siteId: string, article: string): string {
  const query = new URLSearchParams({ baustelle: siteId, art: "material", text: article });
  return `/meldungen/neu?${query.toString()}`;
}
