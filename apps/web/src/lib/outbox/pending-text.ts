/**
 * Text für den Hinweis über dem Inhalt, solange etwas auf dem Handy wartet („1 Meldung wartet“).
 * Nie als gesendet formulieren: Gezählt wird nur, was der Server noch nicht bestätigt hat.
 */
export function pendingText({ total, reports }: { total: number; reports: number }): string {
  const photos = total - reports;
  const parts = [
    reports > 0 && (reports === 1 ? "1 Meldung" : `${reports} Meldungen`),
    photos > 0 && (photos === 1 ? "1 Foto" : `${photos} Fotos`),
  ].filter(Boolean);
  return `${parts.join(" und ")} ${total === 1 ? "wartet" : "warten"}`;
}
