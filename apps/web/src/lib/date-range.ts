const NBSP = "\u00a0";

/** `JJJJ-MM-TT` → `TT.MM.JJJJ`, ohne Umweg über Zeitzonen. */
function format(date: string): { day: string; month: string; year: string; full: string } {
  const [year = "", month = "", day = ""] = date.split("-");
  return { day, month, year, full: `${day}.${month}.${year}` };
}

/**
 * Zeitraum in kurzer Form: „19.–22.12.2026“, „31.12.2026 – 10.01.2027“, „ab 03.12.2026“.
 * Umbruch ist nur nach dem Gedankenstrich möglich, nie zwischen „ab“/„bis“ und Datum.
 */
export function formatDateRange(start: string | null, end: string | null): string | null {
  if (start && end) {
    const from = format(start);
    const to = format(end);
    if (start === end) return from.full;
    if (from.year === to.year && from.month === to.month) return `${from.day}.–${to.full}`;
    return `${from.full}${NBSP}– ${to.full}`;
  }
  if (start) return `ab${NBSP}${format(start).full}`;
  if (end) return `bis${NBSP}${format(end).full}`;
  return null;
}
