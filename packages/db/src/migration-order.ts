/** Eine Migration würde übersprungen. Die Meldung ist für den Menschen am Server und enthält keine Daten. */
export class MigrationOrderError extends Error {}

/**
 * Drizzle vergleicht bis Version 1.0 nur mit dem Zeitpunkt der zuletzt angewendeten Migration: Ältere, die noch fehlen,
 * überspringt es ohne Meldung. Das passiert, wenn Branches in anderer Reihenfolge gemergt werden, als ihre Migrationen
 * entstanden sind, oder wenn eine Datenbank zwischen Branches wechselt.
 */
export function checkMigrationOrder(
  local: readonly { when: number; tag: string }[],
  applied: readonly number[],
): void {
  const inDatabase = new Set(applied);
  const open = local.filter((migration) => !inDatabase.has(migration.when));
  if (open.length === 0) return; // auch: älterer Stand auf neuerer Datenbank (Zurücknehmen)
  const last = Math.max(0, ...applied);
  const skipped = open.filter((migration) => migration.when <= last).map((migration) => migration.tag);
  const known = new Set(local.map((migration) => migration.when));
  const problem =
    skipped.length > 0
      ? `Diese Migrationen würden übersprungen: ${skipped.join(", ")}.`
      : applied.some((when) => !known.has(when))
        ? "Die Datenbank stammt von einem anderen Stand (fremde Migrationen)."
        : null;
  if (problem)
    throw new MigrationOrderError(
      `${problem} Es wurde nichts geändert. Testdaten: Datenbank löschen und neu anlegen. Produktion: docs/datenbank.md, „Reihenfolge der Migrationen“.`,
    );
}
