// Regeln für die Anonymisierung der WinWorker-Testkopie: welche Spalte wie behandelt wird.
// Arten: NAME, USER, ADR, DATEI (Pseudonym), PLZ, TEL, MAIL (Ersatzwert), TEXT ("anonymisiert"), LEER (NULL).
// Änderungen hier, dann `node build-anonymize.mjs <ddl-ordner>` und `node test-anonymize.mjs <ddl-ordner>`.

/** Spaltenname -> Art, gilt in allen Tabellen. */
const EXACT = {
  NAME: [
    "sVorname",
    "sNamePartner",
    "sVornamePartner",
    "sFirma",
    "sFirmaName",
    "sKunde",
    "sMA",
    "sTeilnehmer",
    "sGespraechspartner",
    "sGesprochenMit",
    "sAusgegebenAnName",
    "sRueckgabeDurchName",
    "sAuftragErteiltDurch",
    "sObjAnsprechpartner",
    "sStandortAnsprechpartner",
    "sSachbearbeiter",
    "sSachbearbeiterKuerzel",
    "sBearbeiter",
    "sErsteller",
    "sAutor",
    "sGeprueftDurch",
    "sAdressePruefer",
    "sKontoinhaber",
    "sKontoInhaber",
    "sBankkontoInhaber",
    "sBankkontoInhaber2",
    "sCalcLable",
    "sCalcLable2",
    "sCalcLabel",
    "sReceiver",
    "sAltAbsender",
    "sMobileUnitName",
    "sMobileUnitUserName",
    "sRKurz",
    "sOKurz",
    "sPKurz",
    "sLKurz",
  ],
  USER: [
    "sSMBName",
    "sUser",
    "sUserName",
    "sUserDomainName",
    "sFreigabeDurchSMBUser",
    "sComputer",
    "sComputerName",
    "sCrmUsername",
    "sIdsBenutzername",
    "sIdsKundennummer",
    "sZendeskUserID",
    "sLetzteAnmeldungAn",
    "BACKUP_sLetzteAnmeldungAn",
    "sSID",
    "BACKUP_sSID",
    "sProcessPath",
    "sArbeitsplatz",
    "sArbeitsplatzStorno",
    "sZeiterfassungsId",
  ],
  ADR: [
    "sStrasse",
    "sStraße",
    "sOrt",
    "sPostfach",
    "sWohnung",
    "sZusatz",
    "sZusatz2",
    "sBaustelle",
    "sBauvorhaben",
    "sProjekt",
    "Projektname",
    "sProjektzweigBezeichnung",
    "sBetreff",
    "sBetreff1",
    "sBetreff2",
    "sBetreff3",
    "sCalcBetreffzeile1",
    "sCalcBetreffzeile2",
    "sCalcBetreffzeile3",
    ...[1, 2, 3, 4, 5, 6, 7].flatMap((i) => [`sR${i}`, `sO${i}`, `sP${i}`]),
  ],
  PLZ: ["sPLZ", "sPostfachPLZ"],
  TEL: ["sMSN", "sMSN Intern"],
  MAIL: ["sEmail", "sEMail", "sEmail_Volltext", "sBuchhaltungEmail", "sVertragEmail", "sSachbearbeiterEmail"],
  DATEI: [
    "sDateiname",
    "sFilename",
    "sFileName",
    "sSourceFileName",
    "sSourcePath",
    "sDestPath",
    "sPfad",
    "sExportierterDateiname",
    "sAwsKeyName",
    "sAwsThumbnailKeyName",
  ],
  LEER: [
    // Bank, Steuer
    "sIBAN",
    "sIban",
    "sIBAN2",
    "sBIC",
    "sBIC2",
    "sSwift",
    "sBLZ",
    "sKontoNr",
    "sBankkontoNr",
    "sBankname",
    "sBankname2",
    "sSepaMandatsreferenz",
    "sMandatsreferenz",
    "sUStIDNr",
    "sSteuerNr",
    "sEndToEndID",
    "sWWW",
    // Geheimnisse
    "Passwort",
    "sVotingDBPasswordHash",
    "sEncryptionKey",
    "sCrmPassword",
    "sAwsAccessKeyID",
    "sAwsSecretAccessKey",
    "sAwsSecretKey",
    "sIdsPasswort",
    "sToken",
    // Adress-Schnappschüsse, Bilder
    "sKundeXml",
    "sPlanungXml",
    "sObjektXml",
    "sLeistungsempfaengerXml",
    "sOriginalXmlInfo",
    "sFormValuesXml",
    "sEInvoiceHtmlVisualization",
    "sImageBase64",
    // Personenbezogene Daten
    "GeburtsDatum",
    "dzJahrestag",
    "dzCalcJahrestagVon",
    "dzCalcJahrestagBis",
    "sJahrestag",
    "cStundenLohn",
    "cStundensatz",
    "BACKUP_Minutenlohn",
  ],
  TEXT: [
    "sMemo",
    "sNotiz",
    "sHinweis",
    "sHinweistext",
    "sProjektHinweis",
    "sObjMAInfo",
    "sObjWegbeschreibung",
    "sSmsMemo",
    "sNachricht",
    "sVermerk",
    "sStornogrund",
    "sAbgesagtGrund",
    "sUngeklaertGrund",
    "sHiddenGrund",
    "sEingriffErforderlichGrund",
    "sTask",
    "sTaskResult",
    "sInfo",
    "sVerwendungszweck",
    "sBuchtext",
    "sBelegtext",
    "sAltZuweisung",
    "sSchlagwortSuche",
    "sVolltextSuche",
    "sNachtext",
    "sItemText",
    "sTaetigkeit",
    "sInfoTool",
    "sInfoToolXML",
    "sASP_Volltext",
    "sStandortInfo",
    "sGraphLable",
  ],
};

/** Muster für Spaltennamen, gelten in allen Tabellen. */
const PATTERNS = [
  [/^s(SMB|Smb)User/, "USER"],
  [/^sRechner/, "USER"],
  [/^s\w*(Telefon|Mobil|Fax|Privat)(_Volltext)?$/, "TEL"],
  [/^sBemerkung/, "TEXT"],
  [/(Longitude|Latitude|Lattitute)$/, "LEER"],
];

/** Allgemeine Spaltennamen nur in bestimmten Tabellen ("*" = überall). */
const PER_TABLE = {
  NAME: {
    sName: [
      "Adressen.Ansprechpartner",
      "Adressen.Kunden",
      "Adressen.Lieferanten",
      "Personal.GehaltsEmpfaenger",
      "Personal.LohnEmpfaenger",
      "Betriebsdaten.Identities",
      "Betriebsdaten.FremdBankkonten",
      "Projekte.EdifactBelege_Adressen",
      "Projekte.Kontobewegung",
      "Ressourcen.Termine",
    ],
    sName2: ["*"],
    sTitel: ["Projekte.Briefe"],
  },
  TEXT: {
    sText: ["Adressen.Termine", "Workflow.Notes"],
    sBeschreibung: [
      "Projekte.Projekte",
      "Ressourcen.Termine",
      "Mitschreibung.Stundenmitschreibung",
      "Mitschreibung.StundenmitschreibungUnverarbeitet",
      "Arbeitspakete.HistorieIstStandMeldung",
      "Ressourcen.Ressourcen",
    ],
    sXMLInfo: [
      "Projekte.Bücher",
      "Projekte.DokumentenManagement",
      "Projekte.Dokumentenmanagement_Splits",
      "Personal.MobileUnits",
    ],
    sXmlInfo: ["Mitschreibung.Stundenmitschreibung", "Workflow.EventHandler", "Workflow.WorkflowEvents"],
    sWert: ["Betriebsdaten.Betriebsdaten_Memo"],
  },
};

/** Tabellen, die ganz geleert werden (Standortdaten). */
export const CLEAR_TABLES = [["Mitschreibung", "Mitarbeiterortungen"]];

const moduleOf = (db) => db.replace(/^WinWorker_/, "").replace(/_[^_]+$/, "");

/** Regeln aus dem DDL-Modell: [{ modul, tab, col, art }] */
export function buildRules(model) {
  const rows = [];
  for (const [db, d] of Object.entries(model)) {
    const modul = moduleOf(db);
    for (const [tab, t] of Object.entries(d.tables)) {
      for (const c of t.cols) {
        let art = null;
        for (const [a, names] of Object.entries(EXACT)) if (names.includes(c.n)) art = a;
        if (!art) for (const [re, a] of PATTERNS) if (re.test(c.n)) art = a;
        for (const [a, cols] of Object.entries(PER_TABLE)) {
          const list = cols[c.n];
          if (list && (list.includes("*") || list.includes(`${modul}.${tab}`))) art = a;
        }
        if (art) rows.push({ modul, tab, col: c.n, art });
      }
    }
  }
  return rows;
}

const esc = (s) => s.replace(/'/g, "''");
export const rulesToSqlValues = (rows) =>
  rows.map((r) => `  (N'${esc(r.modul)}', N'${esc(r.tab)}', N'${esc(r.col)}', '${r.art}')`).join(",\n");
