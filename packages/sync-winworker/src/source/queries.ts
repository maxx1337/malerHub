import type { ImportEntity } from "@malerhub/shared/winworker-import";

/**
 * SQL-Abfragen gegen WinWorker. Jede Abfrage benennt die Spalten per Alias in die festen Namen um,
 * die `mapping.ts` erwartet.
 *
 * TODO(16.12.2026): WinWorker-Tabellen und -Spalten sind noch unbekannt. Alle `TODO_…`-Namen
 * nach dem Termin ersetzen. Solange ein `TODO_` enthalten ist, verweigert der Dienst den
 * Zugriff auf die echte Datenbank (nur `WINWORKER_SOURCE=mock` funktioniert).
 *
 * Regeln (werden in `read-only.ts` erzwungen): nur SELECT/WITH, keine Kommentare, kein `;`.
 * Datensparsamkeit: nur die Spalten aus dem Import-Vertrag lesen, nie `SELECT *`.
 */
export const WINWORKER_QUERIES: Record<ImportEntity, string> = {
  // Nur Kunden, die an einer übertragenen Baustelle hängen (nicht der ganze Kundenstamm).
  customers: `
    SELECT k.TODO_KundenId AS external_id, k.TODO_Name AS name
    FROM dbo.TODO_Kunden AS k
    WHERE EXISTS (SELECT 1 FROM dbo.TODO_Baustellen AS b WHERE b.TODO_KundenId = k.TODO_KundenId AND b.TODO_Aktiv = 1)`,

  sites: `
    SELECT b.TODO_BaustellenId AS external_id, b.TODO_Nummer AS number, b.TODO_Bezeichnung AS name,
      b.TODO_Strasse AS street, b.TODO_Plz AS postal_code, b.TODO_Ort AS city,
      b.TODO_KundenId AS customer_external_id, b.TODO_Aktiv AS active,
      b.TODO_Beginn AS start_date, b.TODO_Ende AS end_date
    FROM dbo.TODO_Baustellen AS b
    WHERE b.TODO_Aktiv = 1`,

  // Nur aktive Mitarbeitende; ausgeschiedene fehlen im Schnappschuss und werden in der App deaktiviert.
  employees: `
    SELECT m.TODO_MitarbeiterId AS external_id, m.TODO_PersonalNr AS personnel_number,
      m.TODO_Vorname AS first_name, m.TODO_Nachname AS last_name, m.TODO_Aktiv AS active
    FROM dbo.TODO_Mitarbeiter AS m
    WHERE m.TODO_Aktiv = 1`,

  materials: `
    SELECT a.TODO_ArtikelId AS external_id, a.TODO_ArtikelNr AS article_number,
      a.TODO_Bezeichnung AS name, a.TODO_Einheit AS unit, a.TODO_Aktiv AS active
    FROM dbo.TODO_Artikel AS a`,
};

export function queriesConfigured(queries: Record<ImportEntity, string> = WINWORKER_QUERIES): boolean {
  return !Object.values(queries).some((q) => q.includes("TODO_"));
}
