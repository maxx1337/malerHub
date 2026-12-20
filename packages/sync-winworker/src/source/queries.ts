import type { ImportEntity } from "@malerhub/shared/winworker-import";

/**
 * SQL-Abfragen gegen WinWorker. Jede Abfrage benennt die Spalten per Alias in die festen Namen um,
 * die `mapping.ts` erwartet. Feldzuordnung und Befunde: docs/winworker-analyse.md, Abschnitt 4.
 *
 * WinWorker legt pro Modul eine eigene Datenbank an (`WinWorker_<Modul>_<Mandant>`). Die Abfragen
 * lesen über DB-Grenzen mit dreiteiligen Namen; der WinWorker-Mandant kommt aus der Konfiguration
 * (`WINWORKER_SQL_DATABASE`), nie aus dem Code.
 *
 * Regeln (werden in `read-only.ts` erzwungen): nur SELECT/WITH, keine Kommentare, kein `;`.
 * Datensparsamkeit: nur die Spalten aus dem Import-Vertrag lesen, nie `SELECT *`.
 */

/** WinWorker-Module (= Datenbanken), aus denen der Sync liest. */
export const WINWORKER_MODULES = ["Adressen", "Projekte", "Personal", "Positionen", "Stammdaten"] as const;
export type WinWorkerModule = (typeof WINWORKER_MODULES)[number];

/**
 * WinWorker-Mandantennamen vergibt der Betrieb (der erste heißt standardmäßig `Standard`, weitere z. B.
 * `Zweitmandant`). Erlaubt: Buchstaben (auch Umlaute), Ziffern, `_`, `-`. Nie `]`, `'`, Leerzeichen.
 */
export const WINWORKER_NAME_PART = /^[\p{L}\p{N}_-]+$/u;
/** Modulnamen enthalten keinen Unterstrich, der Rest nach `WinWorker_<Modul>_` ist der Mandant. */
const DATABASE_NAME = /^WinWorker_([A-Za-z]+)_(.+)$/;

/** Mandant aus einem DB-Namen wie `WinWorker_Projekte_Standard` (→ `Standard`). */
export function winworkerTenantFromDatabase(database: string): string {
  const match = DATABASE_NAME.exec(database);
  if (!match?.[2] || !WINWORKER_NAME_PART.test(match[2])) {
    throw new Error(
      "WINWORKER_SQL_DATABASE muss eine WinWorker-Datenbank sein (WinWorker_<Modul>_<Mandant>, z. B. WinWorker_Projekte_Standard).",
    );
  }
  return match[2];
}

export function winworkerDatabase(module: WinWorkerModule, tenant: string): string {
  if (!WINWORKER_NAME_PART.test(tenant)) {
    throw new Error("Ungültiger WinWorker-Mandant (nur Buchstaben, Ziffern, _ und -).");
  }
  return `WinWorker_${module}_${tenant}`;
}

/** Leer oder nur Leerzeichen → NULL. */
const trimmed = (column: string) => `NULLIF(LTRIM(RTRIM(${column})), '')`;

/**
 * WinWorker speichert „kein Datum“ als 1800-01-01. Echte Werte als `date`, sonst NULL.
 */
const realDate = (column: string) => `CASE WHEN ${column} > '1900-01-01' THEN CAST(${column} AS date) END`;

export function buildWinworkerQueries(tenant: string): Record<ImportEntity, string> {
  const db = (module: WinWorkerModule) => `[${winworkerDatabase(module, tenant)}].dbo`;

  // Laufende Baustellen: aktiv, nicht archiviert/abgeschlossen, keine internen Projekte (Urlaub, Lager …).
  const activeSite = (p: string) =>
    `${p}.bAktiv = 1 AND ISNULL(${p}.bArchiv, 0) = 0 AND ISNULL(${p}.bIstAbgeschlossen, 0) = 0 AND ISNULL(${p}.bUnproduktiv, 0) = 0`;
  // Aktive Mitarbeitende: Abgang leer, 1800-01-01 oder heute/später; keine Rechenposten, keine Musterdaten.
  const activeEmployee = (m: string) =>
    `ISNULL(${m}.bKalkulatorisch, 0) = 0 AND ISNULL(${m}.bIstMusterdatensatz, 0) = 0 AND (${m}.Abgang IS NULL OR ${m}.Abgang < '1900-01-01' OR ${m}.Abgang >= CAST(GETDATE() AS date))`;
  // Maßgebliche Leistung einer laufenden Baustelle: das erteilte Hauptangebot (nicht storniert, kein Nachtrag),
  // und zwar nur, wenn es genau eines gibt (Projekt-Kennzeichen AuftragErteilt). Sonst keine Leistungen:
  // nicht raten (docs/winworker-analyse.md, Abschnitt 4a). Preise werden nie gelesen.
  const orderOffer = (b: string, a: string) =>
    `JOIN ${db("Projekte")}.[Bücher] AS ${b} ON ${b}.ProjektIndex = p.ProjektIndex AND ${b}.Buchart = 2 AND ISNULL(${b}.Storno, 0) = 0
      JOIN ${db("Projekte")}.Angebot AS ${a} ON ${a}.gBuchID = ${b}.gID AND ${a}.AuftragErteilt = 1 AND ISNULL(${a}.bIstNachtrag, 0) = 0`;
  const orderedSite = `ISNULL(p.AuftragErteilt, 0) = 1 AND (
        SELECT COUNT(*) FROM ${db("Projekte")}.[Bücher] AS bc
        JOIN ${db("Projekte")}.Angebot AS ac ON ac.gBuchID = bc.gID AND ac.AuftragErteilt = 1 AND ISNULL(ac.bIstNachtrag, 0) = 0
        WHERE bc.ProjektIndex = p.ProjektIndex AND bc.Buchart = 2 AND ISNULL(bc.Storno, 0) = 0) = 1`;
  // Echte Adressen: keine Musterdaten, keine in WinWorker anonymisierten Datensätze.
  const realAddress = (k: string) =>
    `ISNULL(${k}.bAnonymisiert, 0) = 0 AND ISNULL(${k}.bIstMusterdatensatz, 0) = 0`;

  return {
    // Nur Kunden, die an einer übertragenen Baustelle hängen (nicht der ganze Adressstamm).
    // Firma (AnFirma) → sFirma, sonst „Name, Vorname“; ohne Namen ersatzweise sFirma.
    customers: `
    SELECT k.StammIndex AS external_id,
      CASE
        WHEN k.AnFirma = 1 AND LEN(k.sFirma) > 0 THEN k.sFirma
        WHEN LEN(k.sName) > 0 THEN CONCAT(k.sName, CASE WHEN LEN(k.sVorname) > 0 THEN CONCAT(', ', k.sVorname) END)
        ELSE k.sFirma
      END AS name
    FROM ${db("Adressen")}.Kunden AS k
    WHERE ${realAddress("k")}
      AND EXISTS (SELECT 1 FROM ${db("Projekte")}.Projekte AS p WHERE p.KundenIndex = k.StammIndex AND ${activeSite("p")})`,

    // Adresse nur aus der Objektadresse (lObjektIndex → Kunden). Die Kundenadresse ist meist die
    // Rechnungsadresse und wird bewusst nicht als Baustellenadresse übernommen.
    sites: `
    SELECT p.ProjektIndex AS external_id, p.sProjektNummer AS number,
      LEFT(COALESCE(${trimmed("p.sProjekt")}, ${trimmed("p.sBauvorhaben")}, ${trimmed("p.sBaustelle")}), 200) AS name,
      o.sStrasse AS street, o.sPLZ AS postal_code, o.sOrt AS city,
      k.StammIndex AS customer_external_id, p.bAktiv AS active,
      ${realDate("p.dzStart")} AS start_date, ${realDate("p.dzEnde")} AS end_date
    FROM ${db("Projekte")}.Projekte AS p
    LEFT JOIN ${db("Adressen")}.Kunden AS o ON p.lObjektIndex > 0 AND o.StammIndex = p.lObjektIndex AND ${realAddress("o")}
    LEFT JOIN ${db("Adressen")}.Kunden AS k ON p.KundenIndex > 0 AND k.StammIndex = p.KundenIndex AND ${realAddress("k")}
    WHERE ${activeSite("p")}`,

    // Nur aktive Mitarbeitende (Abgang leer, 1800-01-01 oder heute/später); ausgeschiedene fehlen im
    // Schnappschuss und werden in der App deaktiviert. Kalkulatorische Mitarbeitende sind Rechenposten.
    employees: `
    SELECT m.StammIndex AS external_id, m.sMANr AS personnel_number,
      m.sVorname AS first_name, m.sName AS last_name, CAST(1 AS bit) AS active
    FROM ${db("Personal")}.LohnEmpfaenger AS m
    WHERE ${activeEmployee("m")}`,

    // Nicht der ganze Artikelstamm (ca. 183.000, meist Datanorm-Kataloge), sondern nur Artikel aus den
    // Materialpositionen (AngPos_Material, StammIndex 0 = freier Text) von laufenden Baustellen plus
    // gängige Artikel: in mindestens 2 Projekten, die laufen oder in den letzten 2 Jahren mobil
    // bearbeitet bzw. abgerechnet wurden. Artikelnummer: Datanorm-Artikelnummer, sonst sFremdIndex.
    materials: `
    SELECT a.StammIndex AS external_id,
      COALESCE(${trimmed("a.sCalcDNArtikelNr")}, ${trimmed("a.sFremdIndex")}) AS article_number,
      a.sKurztext AS name, a.sEinheit AS unit,
      CASE WHEN a.dzAuslaufArtikel > '1900-01-01' AND a.dzAuslaufArtikel <= GETDATE() THEN 0 ELSE 1 END AS active
    FROM ${db("Stammdaten")}.Material AS a
    WHERE ISNULL(a.bIstMusterdatensatz, 0) = 0
      AND a.StammIndex IN (
        SELECT m.StammIndex FROM ${db("Positionen")}.AngPos_Material AS m
        JOIN ${db("Projekte")}.Projekte AS p ON p.ProjektIndex = m.PrjIndex
        WHERE m.StammIndex > 0 AND ${activeSite("p")}
        UNION
        SELECT m.StammIndex FROM ${db("Positionen")}.AngPos_Material AS m
        JOIN ${db("Projekte")}.Projekte AS p ON p.ProjektIndex = m.PrjIndex
        WHERE m.StammIndex > 0
          AND ((${activeSite("p")}) OR p.dzMobileDataChanged >= DATEADD(year, -2, GETDATE())
            OR p.dzAbgerechnet >= DATEADD(year, -2, GETDATE()))
        GROUP BY m.StammIndex HAVING COUNT(DISTINCT m.PrjIndex) >= 2)`,

    // Einteilung (Vertrag v1.1): Plantafel Projekte.RessourcenEinteilung, nur Personen (eRessourcenTyp 1).
    // Maßgeblich sind die realen Termine (dzRealer…), nicht die Darstellungswerte der Plantafel (dzItem…).
    // Zeitfenster heute −7 bis heute +28 Tage, nur laufende Baustellen und aktive Mitarbeitende. Keine Uhrzeiten.
    assignments: `
    SELECT r.cItemId AS external_id, r.lProjektIndex AS site_external_id, r.lMitarbeiterIndex AS employee_external_id,
      CAST(r.dzRealerStartTermin AS date) AS start_date, CAST(r.dzRealerEndTermin AS date) AS end_date
    FROM ${db("Projekte")}.RessourcenEinteilung AS r
    JOIN ${db("Projekte")}.Projekte AS p ON p.ProjektIndex = r.lProjektIndex AND ${activeSite("p")}
    JOIN ${db("Personal")}.LohnEmpfaenger AS m ON m.StammIndex = r.lMitarbeiterIndex AND ${activeEmployee("m")}
    WHERE r.eRessourcenTyp = 1
      AND r.dzRealerStartTermin > '1900-01-01' AND r.dzRealerEndTermin > '1900-01-01'
      AND r.dzRealerEndTermin >= DATEADD(day, -7, CAST(GETDATE() AS date))
      AND r.dzRealerStartTermin < DATEADD(day, 29, CAST(GETDATE() AS date))`,

    // Ansprechpartner der Baustelle: nur Projekte.lKundeASP (die anderen Verweise sind bei laufenden Baustellen
    // leer). Nur Name und eine Telefonnummer (Mobil, sonst Festnetz); keine E-Mail, Funktion, Adresse, Memo.
    siteContacts: `
    SELECT CONCAT(p.ProjektIndex, ':', a.StammIndex) AS external_id, p.ProjektIndex AS site_external_id,
      ${trimmed("CONCAT(a.sVorname, ' ', a.sName)")} AS name,
      COALESCE(${trimmed("a.sMobil")}, ${trimmed("a.sTelefon")}) AS phone
    FROM ${db("Projekte")}.Projekte AS p
    JOIN ${db("Adressen")}.Ansprechpartner AS a ON a.StammIndex = p.lKundeASP
    WHERE p.lKundeASP > 0 AND ${activeSite("p")}`,

    // Leistungen: Positionen (ClassType 1) des maßgeblichen Belegs, ohne Alternativ- und Bedarfspositionen,
    // in Belegreihenfolge (lCounter). Titel der Gliederung = sTitelTxt1. Keine Preise, kein Langtext.
    siteItems: `
    SELECT ap.lCounter AS external_id, p.ProjektIndex AS site_external_id, LEFT(${trimmed("ap.sPosition")}, 32) AS item_position,
      LEFT(${trimmed("ap.sTitelTxt1")}, 200) AS title, LEFT(${trimmed("ap.sKurztext")}, 300) AS short_text,
      NULLIF(ap.dBelegMasse, 0) AS quantity, LEFT(${trimmed("ap.sEinheit")}, 20) AS unit,
      CAST(ROW_NUMBER() OVER (PARTITION BY p.ProjektIndex ORDER BY ap.lCounter) - 1 AS int) AS sort_order
    FROM ${db("Projekte")}.Projekte AS p
    ${orderOffer("b", "a")}
    JOIN ${db("Positionen")}.AngPos AS ap ON ap.gBuchID = b.gID AND ap.ClassType = 1
      AND ISNULL(ap.bAlternativ, 0) = 0 AND ISNULL(ap.bBeiBedarf, 0) = 0
    WHERE ${activeSite("p")} AND ${orderedSite}
      AND ${trimmed("ap.sPosition")} IS NOT NULL AND ${trimmed("ap.sKurztext")} IS NOT NULL`,

    // Material: Planmenge (Menge × Verbrauch) aus AngPos_Material desselben Belegs, je Baustelle nach Artikel
    // (StammIndex) bzw. Text und Einheit aufsummiert. Ohne Material zu Alternativ-/Bedarfspositionen.
    // Keine Preise, Lieferanten oder Hersteller.
    siteMaterials: `
    SELECT CONCAT(x.site_external_id, ':', x.material_key, ':', ISNULL(x.unit, '')) AS external_id,
      x.site_external_id, MAX(x.material_external_id) AS material_external_id,
      MIN(x.name) AS name, SUM(x.quantity) AS quantity, x.unit
    FROM (
      SELECT p.ProjektIndex AS site_external_id,
        CASE WHEN m.StammIndex > 0 THEN m.StammIndex END AS material_external_id,
        CASE WHEN m.StammIndex > 0 THEN CONCAT('A', m.StammIndex)
          ELSE CONCAT('T', CONVERT(varchar(32), HASHBYTES('MD5', UPPER(${trimmed("m.sKurztext")})), 2)) END AS material_key,
        LEFT(${trimmed("m.sKurztext")}, 300) AS name, NULLIF(m.dPlanMenge, 0) AS quantity,
        LEFT(${trimmed("m.sEinheit")}, 20) AS unit
      FROM ${db("Projekte")}.Projekte AS p
      ${orderOffer("b", "a")}
      JOIN ${db("Positionen")}.AngPos_Material AS m ON m.gBuchID = b.gID
      WHERE ${activeSite("p")} AND ${orderedSite} AND ${trimmed("m.sKurztext")} IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM ${db("Positionen")}.AngPos AS ap
          WHERE ap.gBuchID = m.gBuchID AND ap.uUniquePosId = m.uUniquePosId
            AND (ISNULL(ap.bAlternativ, 0) = 1 OR ISNULL(ap.bBeiBedarf, 0) = 1))
    ) AS x
    GROUP BY x.site_external_id, x.material_key, x.unit`,
  };
}

/** Erkennt nicht ersetzte Platzhalter (`TODO_…`); dann verweigert der Dienst die echte Datenbank. */
export function queriesConfigured(queries: Record<ImportEntity, string>): boolean {
  return !Object.values(queries).some((q) => q.includes("TODO_"));
}
