const list = new Intl.ListFormat("de");

/**
 * Text für den Hinweis über dem Inhalt, solange etwas auf dem Handy wartet („1 Meldung wartet“).
 * Nie als gesendet formulieren: Gezählt wird nur, was der Server noch nicht bestätigt hat.
 */
export function pendingText({
  total,
  reports,
  announcements,
}: {
  total: number;
  reports: number;
  announcements: number;
}): string {
  const photos = total - reports - announcements;
  const parts = [
    reports > 0 && (reports === 1 ? "1 Meldung" : `${reports} Meldungen`),
    announcements > 0 && (announcements === 1 ? "1 Aushang" : `${announcements} Aushänge`),
    photos > 0 && (photos === 1 ? "1 Foto" : `${photos} Fotos`),
  ].filter((part) => part !== false);
  return `${list.format(parts)} ${total === 1 ? "wartet" : "warten"}`;
}
