-- WinWorker-TESTKOPIE anonymisieren (pseudonymisieren). NIE auf dem Live-Server ausführen.
-- ERZEUGTE DATEI: nicht von Hand ändern. Vorlage tools/anonymize-template.sql, Regeln tools/rules.mjs,
-- neu bauen mit `node tools/build-anonymize.mjs <ddl-ordner>`, testen mit `node tools/test-anonymize.mjs <ddl-ordner>`.
--
-- Zweck: Ein wiederhergestelltes Backup der WinWorker-DBs auf einem eigenen Test-Server so verändern,
-- dass MalerHub dagegen entwickeln und testen kann, ohne echte Personendaten zu sehen.
-- Ausführen durch die IT/den Admin auf dem TEST-Server, nachdem alle DBs eines Mandanten wiederhergestellt sind.
--
-- Was passiert (Regelliste unten, erzeugt mit tools/build-anonymize.mjs aus den DDL-Exporten, 669 Spalten in 194 Tabellen):
--   NAME/ADR/USER/DATEI  Namen, Adressen, Windows-Benutzer/Rechner, Dateinamen -> Pseudonym "Name-1A2B3C…"
--                        (gleicher Originalwert -> gleiches Pseudonym in allen Tabellen/DBs, Verknüpfungen bleiben)
--   PLZ / TEL / MAIL     5-stellige Zahl / Telefonnummer "0…" / "…@example.test", ebenfalls aus dem Hash
--   TEXT                 Freitexte (Memo, Bemerkung, Notiz, Hinweis, Log-Infos, Verwendungszweck …) -> "anonymisiert"
--   LEER                 Bank, Steuer-IDs, Geheimnisse, Geburtsdatum, Geodaten, Stundenlohn, Adress-XML -> NULL
--   Tabelle leeren       Mitschreibung.Mitarbeiterortungen (Standortdaten)
-- Nicht verändert: Schlüssel, Beträge, Mengen, Datumswerte (außer oben), Katalog-/Leistungstexte, Positionstexte.
--
-- Pseudonyme sind mit einem zufälligen Salz pro Lauf gebildet (nicht gespeichert, nicht umkehrbar).
-- Es bleibt eine Pseudonymisierung: Datensätze sind über Schlüssel weiter verknüpft. Die Kopie daher
-- nicht weitergeben. Gelöschte Inhalte können bis zum Überschreiben in Datendateien/Log stehen bleiben:
-- von der anonymisierten DB kein Backup weitergeben, nur per SQL darauf zugreifen.
--
-- Schutz gegen falschen Server:
--   1. @testServer muss genau @@SERVERNAME des Test-Servers sein (SELECT @@SERVERNAME), sonst Abbruch.
--      Voreinstellung: der Docker-Testserver aus tools/testserver.ps1 (Hostname winworker-test).
--   2. Abbruch, wenn ein WinWorker-Programm mit dem Server verbunden ist.
--   3. Schreiben nur mit @apply = 1 UND @bestaetigung = N'TESTKOPIE ANONYMISIEREN'.
-- Erst mit @apply = 0 laufen lassen (zeigt nur an), dann mit @apply = 1. Wiederholbar.
-- Danach den Prüfteil am Ende ausführen.

USE [master];
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @testServer   sysname       = N'winworker-test'; -- Hostname des Docker-Testservers (tools/testserver.ps1)
DECLARE @suffix       nvarchar(50)  = N'_Standard';   -- WinWorker-Mandant
DECLARE @apply        bit           = 0;              -- 0 = nur anzeigen, 1 = ausführen
DECLARE @bestaetigung nvarchar(100) = N'';            -- für @apply = 1: N'TESTKOPIE ANONYMISIEREN'

IF @@SERVERNAME IS NULL OR @@SERVERNAME <> @testServer
  THROW 50001, N'Falscher Server: @testServer stimmt nicht mit @@SERVERNAME überein. Abbruch.', 1;
IF EXISTS (SELECT 1 FROM sys.dm_exec_sessions WHERE session_id <> @@SPID AND program_name LIKE N'%WinWorker%')
  THROW 50002, N'Ein WinWorker-Programm ist mit diesem Server verbunden. Das ist kein reiner Test-Server. Abbruch.', 1;
IF @apply = 1 AND @bestaetigung <> N'TESTKOPIE ANONYMISIEREN'
  THROW 50003, N'Für @apply = 1 muss @bestaetigung = N''TESTKOPIE ANONYMISIEREN'' gesetzt sein.', 1;

DECLARE @salt nvarchar(36) = CONVERT(nvarchar(36), NEWID());

IF OBJECT_ID(N'tempdb..#regeln') IS NOT NULL DROP TABLE #regeln;
IF OBJECT_ID(N'tempdb..#spalten') IS NOT NULL DROP TABLE #spalten;
CREATE TABLE #regeln (modul sysname, tabelle sysname, spalte sysname, art varchar(10));
CREATE TABLE #spalten (db sysname, tabelle sysname, spalte sysname, typ sysname, max_length int, is_nullable bit, is_computed bit);

INSERT #regeln (modul, tabelle, spalte, art) VALUES
  (N'Adressen', N'Adress_Container', N'sArbeitsplatz', 'USER'),
  (N'Adressen', N'Ansprechpartner', N'sWohnung', 'ADR'),
  (N'Adressen', N'Ansprechpartner', N'sZusatz', 'ADR'),
  (N'Adressen', N'Ansprechpartner', N'sPLZ', 'PLZ'),
  (N'Adressen', N'Ansprechpartner', N'sMemo', 'TEXT'),
  (N'Adressen', N'Ansprechpartner', N'sName', 'NAME'),
  (N'Adressen', N'Ansprechpartner', N'sOrt', 'ADR'),
  (N'Adressen', N'Ansprechpartner', N'sTelefon', 'TEL'),
  (N'Adressen', N'Ansprechpartner', N'sMobil', 'TEL'),
  (N'Adressen', N'Ansprechpartner', N'sFax', 'TEL'),
  (N'Adressen', N'Ansprechpartner', N'sPTelefon', 'TEL'),
  (N'Adressen', N'Ansprechpartner', N'sEmail', 'MAIL'),
  (N'Adressen', N'Ansprechpartner', N'sStrasse', 'ADR'),
  (N'Adressen', N'Ansprechpartner', N'sVorname', 'NAME'),
  (N'Adressen', N'IdsEinstellungen', N'sRechner', 'USER'),
  (N'Adressen', N'IdsEinstellungen', N'sSMBUser', 'USER'),
  (N'Adressen', N'IdsLogins', N'sIdsBenutzername', 'USER'),
  (N'Adressen', N'IdsLogins', N'sIdsKundennummer', 'USER'),
  (N'Adressen', N'IdsLogins', N'sIdsPasswort', 'LEER'),
  (N'Adressen', N'IdsLogins', N'sRechner', 'USER'),
  (N'Adressen', N'IdsLogins', N'sSMBUser', 'USER'),
  (N'Adressen', N'Kunden', N'sPLZ', 'PLZ'),
  (N'Adressen', N'Kunden', N'dzJahrestag', 'LEER'),
  (N'Adressen', N'Kunden', N'dzCalcJahrestagVon', 'LEER'),
  (N'Adressen', N'Kunden', N'dzCalcJahrestagBis', 'LEER'),
  (N'Adressen', N'Kunden', N'sJahrestag', 'LEER'),
  (N'Adressen', N'Kunden', N'sZusatz2', 'ADR'),
  (N'Adressen', N'Kunden', N'sWWW', 'LEER'),
  (N'Adressen', N'Kunden', N'sMemo', 'TEXT'),
  (N'Adressen', N'Kunden', N'sUStIDNr', 'LEER'),
  (N'Adressen', N'Kunden', N'sZusatz', 'ADR'),
  (N'Adressen', N'Kunden', N'sHinweis', 'TEXT'),
  (N'Adressen', N'Kunden', N'sBLZ', 'LEER'),
  (N'Adressen', N'Kunden', N'sArbeitsplatz', 'USER'),
  (N'Adressen', N'Kunden', N'sSteuerNr', 'LEER'),
  (N'Adressen', N'Kunden', N'sTelefon', 'TEL'),
  (N'Adressen', N'Kunden', N'sMobil', 'TEL'),
  (N'Adressen', N'Kunden', N'sFax', 'TEL'),
  (N'Adressen', N'Kunden', N'sPTelefon', 'TEL'),
  (N'Adressen', N'Kunden', N'sFirma', 'NAME'),
  (N'Adressen', N'Kunden', N'sName', 'NAME'),
  (N'Adressen', N'Kunden', N'sStrasse', 'ADR'),
  (N'Adressen', N'Kunden', N'sOrt', 'ADR'),
  (N'Adressen', N'Kunden', N'sPostfach', 'ADR'),
  (N'Adressen', N'Kunden', N'sTelefon_Volltext', 'TEL'),
  (N'Adressen', N'Kunden', N'sMobil_Volltext', 'TEL'),
  (N'Adressen', N'Kunden', N'sFax_Volltext', 'TEL'),
  (N'Adressen', N'Kunden', N'sPTelefon_Volltext', 'TEL'),
  (N'Adressen', N'Kunden', N'sCalcLable', 'NAME'),
  (N'Adressen', N'Kunden', N'sNamePartner', 'NAME'),
  (N'Adressen', N'Kunden', N'sASP_Volltext', 'TEXT'),
  (N'Adressen', N'Kunden', N'sCalcLable2', 'NAME'),
  (N'Adressen', N'Kunden', N'sEmail', 'MAIL'),
  (N'Adressen', N'Kunden', N'sEmail_Volltext', 'MAIL'),
  (N'Adressen', N'Kunden', N'sVorname', 'NAME'),
  (N'Adressen', N'Kunden', N'sVornamePartner', 'NAME'),
  (N'Adressen', N'Kunden', N'dLocationLongitude', 'LEER'),
  (N'Adressen', N'Kunden', N'dLocationLatitude', 'LEER'),
  (N'Adressen', N'Kunden', N'sBIC', 'LEER'),
  (N'Adressen', N'Kunden', N'sIBAN', 'LEER'),
  (N'Adressen', N'Kunden', N'sBankname', 'LEER'),
  (N'Adressen', N'Kunden', N'sSepaMandatsreferenz', 'LEER'),
  (N'Adressen', N'Kunden', N'sPostfachPLZ', 'PLZ'),
  (N'Adressen', N'Kunden', N'sBemerkung', 'TEXT'),
  (N'Adressen', N'Kunden', N'sBankkontoInhaber', 'NAME'),
  (N'Adressen', N'Kunden', N'sBankkontoInhaber2', 'NAME'),
  (N'Adressen', N'Kunden', N'sBIC2', 'LEER'),
  (N'Adressen', N'Kunden', N'sIBAN2', 'LEER'),
  (N'Adressen', N'Kunden', N'sBankname2', 'LEER'),
  (N'Adressen', N'Kunden', N'sVertragEmail', 'MAIL'),
  (N'Adressen', N'Kunden', N'sBuchhaltungEmail', 'MAIL'),
  (N'Adressen', N'Kunden', N'sBankkontoNr', 'LEER'),
  (N'Adressen', N'Kunden_BlacklistGespraechspartnervorschlaege', N'sGespraechspartner', 'NAME'),
  (N'Adressen', N'Kunden_Portalzugang', N'sAwsAccessKeyID', 'LEER'),
  (N'Adressen', N'Kunden_Portalzugang', N'sAwsSecretKey', 'LEER'),
  (N'Adressen', N'Lieferanten', N'sFirma', 'NAME'),
  (N'Adressen', N'Lieferanten', N'sName', 'NAME'),
  (N'Adressen', N'Lieferanten', N'sVorname', 'NAME'),
  (N'Adressen', N'Lieferanten', N'sStraße', 'ADR'),
  (N'Adressen', N'Lieferanten', N'sPLZ', 'PLZ'),
  (N'Adressen', N'Lieferanten', N'sOrt', 'ADR'),
  (N'Adressen', N'Lieferanten', N'sBemerkung', 'TEXT'),
  (N'Adressen', N'Lieferanten', N'sMobil', 'TEL'),
  (N'Adressen', N'Lieferanten', N'sPTelefon', 'TEL'),
  (N'Adressen', N'Lieferanten', N'sTelefon', 'TEL'),
  (N'Adressen', N'Lieferanten', N'sEMail', 'MAIL'),
  (N'Adressen', N'Lieferanten', N'sFax', 'TEL'),
  (N'Adressen', N'Lieferanten', N'sArbeitsplatz', 'USER'),
  (N'Adressen', N'LogAdrAction', N'sRechner', 'USER'),
  (N'Adressen', N'LogAdrAction', N'sSMBUser', 'USER'),
  (N'Adressen', N'LogAdrAction', N'sInfo', 'TEXT'),
  (N'Adressen', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Adressen', N'LogDBAction', N'sRechner', 'USER'),
  (N'Adressen', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Adressen', N'Nachrichten', N'sFirmaName', 'NAME'),
  (N'Adressen', N'Nachrichten', N'sNachricht', 'TEXT'),
  (N'Adressen', N'Nachrichten', N'sReceiver', 'NAME'),
  (N'Adressen', N'Nachrichten', N'sUser', 'USER'),
  (N'Adressen', N'Nachrichten', N'sBearbeiter', 'NAME'),
  (N'Adressen', N'Sperrungen', N'sUserName', 'USER'),
  (N'Adressen', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Adressen', N'SuchbaumZuordnung', N'sCalcLable', 'NAME'),
  (N'Adressen', N'Termine', N'sRechner', 'USER'),
  (N'Adressen', N'Termine', N'sSMBUser', 'USER'),
  (N'Adressen', N'Termine', N'sText', 'TEXT'),
  (N'Adressen', N'Termine', N'sBetreff', 'ADR'),
  (N'Adressen', N'Termine', N'sOrt', 'ADR'),
  (N'Adressen', N'Termine', N'sAbgesagtGrund', 'TEXT'),
  (N'Adressen', N'WeitereEmailAdressen', N'sBemerkung', 'TEXT'),
  (N'Adressen', N'WeitereEmailAdressen', N'sEmail', 'MAIL'),
  (N'Adressen', N'Zugriff', N'sUser', 'USER'),
  (N'Arbeitspakete', N'AP', N'sOrt', 'ADR'),
  (N'Arbeitspakete', N'AP', N'sMemo', 'TEXT'),
  (N'Arbeitspakete', N'AP', N'sSmsMemo', 'TEXT'),
  (N'Arbeitspakete', N'HistorieIstStandMeldung', N'sBeschreibung', 'TEXT'),
  (N'Arbeitspakete', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Arbeitspakete', N'LogDBAction', N'sRechner', 'USER'),
  (N'Arbeitspakete', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Arbeitspakete', N'Sperrungen', N'sUserName', 'USER'),
  (N'Arbeitspakete', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Arbeitspakete', N'Zugriff', N'sUser', 'USER'),
  (N'Betriebsdaten', N'Bankkonten', N'sBankname', 'LEER'),
  (N'Betriebsdaten', N'Bankkonten', N'sBLZ', 'LEER'),
  (N'Betriebsdaten', N'Bankkonten', N'sBIC', 'LEER'),
  (N'Betriebsdaten', N'Bankkonten', N'sIBAN', 'LEER'),
  (N'Betriebsdaten', N'Bankkonten', N'sKontoinhaber', 'NAME'),
  (N'Betriebsdaten', N'Bankkonten', N'sKontoNr', 'LEER'),
  (N'Betriebsdaten', N'Betriebsdaten_Memo', N'sWert', 'TEXT'),
  (N'Betriebsdaten', N'Dialogeinstellungen', N'sSID', 'USER'),
  (N'Betriebsdaten', N'Feiertage', N'sArbeitsplatz', 'USER'),
  (N'Betriebsdaten', N'Feiertage', N'sSmbUser', 'USER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sName', 'NAME'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sKontoinhaber', 'NAME'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sIBAN', 'LEER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sBIC', 'LEER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sBLZ', 'LEER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sBankname', 'LEER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sSmbUserBestaetigt', 'USER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sRechnerBestaetigt', 'USER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sSmbUserIgnoriert', 'USER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sRechnerIgnoriert', 'USER'),
  (N'Betriebsdaten', N'FremdBankkonten', N'sKontoNr', 'LEER'),
  (N'Betriebsdaten', N'Identities', N'sName', 'NAME'),
  (N'Betriebsdaten', N'Identities', N'sLetzteAnmeldungAn', 'USER'),
  (N'Betriebsdaten', N'LogBetriebsdatenAction', N'sInfo', 'TEXT'),
  (N'Betriebsdaten', N'LogBetriebsdatenAction', N'sRechner', 'USER'),
  (N'Betriebsdaten', N'LogBetriebsdatenAction', N'sSMBUser', 'USER'),
  (N'Betriebsdaten', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Betriebsdaten', N'LogDBAction', N'sRechner', 'USER'),
  (N'Betriebsdaten', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Betriebsdaten', N'SMBUser', N'sSMBName', 'USER'),
  (N'Betriebsdaten', N'SMBUser', N'sSID', 'USER'),
  (N'Betriebsdaten', N'SMBUser', N'sUserDomainName', 'USER'),
  (N'Betriebsdaten', N'SMBUser', N'BACKUP_sLetzteAnmeldungAn', 'USER'),
  (N'Betriebsdaten', N'Sperrungen', N'sUserName', 'USER'),
  (N'Betriebsdaten', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Betriebsdaten', N'UserManagement_AccessRights', N'sBemerkung', 'TEXT'),
  (N'Betriebsdaten', N'UserManagement_AccessRights', N'BACKUP_sSID', 'USER'),
  (N'Betriebsdaten', N'UserManagement_ReportRights', N'BACKUP_sSID', 'USER'),
  (N'DBErweiterung', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'DBErweiterung', N'LogDBAction', N'sRechner', 'USER'),
  (N'DBErweiterung', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'DatanormOtf', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'DatanormOtf', N'LogDBAction', N'sRechner', 'USER'),
  (N'DatanormOtf', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Einstellungen', N'Einstellungen', N'sSmbUser', 'USER'),
  (N'Einstellungen', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Einstellungen', N'LogDBAction', N'sRechner', 'USER'),
  (N'Einstellungen', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Einstellungen', N'Profile', N'sSmbUser', 'USER'),
  (N'Mitschreibung', N'Arbeitszeitkonto_Tagessummen', N'sBemerkung', 'TEXT'),
  (N'Mitschreibung', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Mitschreibung', N'LogDBAction', N'sRechner', 'USER'),
  (N'Mitschreibung', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Mitschreibung', N'LogMSAction', N'sRechner', 'USER'),
  (N'Mitschreibung', N'LogMSAction', N'sSMBUser', 'USER'),
  (N'Mitschreibung', N'LogMSAction', N'sInfo', 'TEXT'),
  (N'Mitschreibung', N'LohnExportJournal', N'sSMBUser', 'USER'),
  (N'Mitschreibung', N'LohnJournal', N'sMA', 'NAME'),
  (N'Mitschreibung', N'LohnexportVorgaenge', N'sSmbUser', 'USER'),
  (N'Mitschreibung', N'LohnexportVorgaenge', N'sRechner', 'USER'),
  (N'Mitschreibung', N'Materialmitschreibung', N'sAutor', 'NAME'),
  (N'Mitschreibung', N'Mitarbeiterortungen', N'dLongitude', 'LEER'),
  (N'Mitschreibung', N'Mitarbeiterortungen', N'dLattitute', 'LEER'),
  (N'Mitschreibung', N'Mitarbeiterortungen', N'sTaetigkeit', 'TEXT'),
  (N'Mitschreibung', N'MobileAnfrageFormular', N'sFormValuesXml', 'LEER'),
  (N'Mitschreibung', N'MobileAnfrageUmkreissuche', N'dLongitude', 'LEER'),
  (N'Mitschreibung', N'MobileAnfrageUmkreissuche', N'dLattitute', 'LEER'),
  (N'Mitschreibung', N'Sperrungen', N'sUserName', 'USER'),
  (N'Mitschreibung', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Mitschreibung', N'Stundenmitschreibung', N'sBeschreibung', 'TEXT'),
  (N'Mitschreibung', N'Stundenmitschreibung', N'sXmlInfo', 'TEXT'),
  (N'Mitschreibung', N'Stundenmitschreibung', N'dStartLocationLatitude', 'LEER'),
  (N'Mitschreibung', N'Stundenmitschreibung', N'dStartLocationLongitude', 'LEER'),
  (N'Mitschreibung', N'Stundenmitschreibung', N'dEndLocationLatitude', 'LEER'),
  (N'Mitschreibung', N'Stundenmitschreibung', N'dEndLocationLongitude', 'LEER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'sZeiterfassungsId', 'USER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'sBeschreibung', 'TEXT'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'sSmbUserTagesfreigabe', 'USER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'sSmbUserProjektfreigabe', 'USER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'sUngeklaertGrund', 'TEXT'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'sArbeitsplatz', 'USER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'sSMBUser', 'USER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'dStartLocationLatitude', 'LEER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'dStartLocationLongitude', 'LEER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'dEndLocationLatitude', 'LEER'),
  (N'Mitschreibung', N'StundenmitschreibungUnverarbeitet', N'dEndLocationLongitude', 'LEER'),
  (N'Mitschreibung', N'Urlaubszeitkonto', N'sBemerkung', 'TEXT'),
  (N'Mitschreibung', N'Vorbelegungsregeln', N'sArbeitsplatz', 'USER'),
  (N'Mitschreibung', N'Vorbelegungsregeln', N'sSMBUser', 'USER'),
  (N'Mitschreibung', N'Zugriff', N'sUser', 'USER'),
  (N'MobileLog', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'MobileLog', N'LogDBAction', N'sRechner', 'USER'),
  (N'MobileLog', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'MobileLog', N'Synchronisationen', N'Projektname', 'ADR'),
  (N'MobileLog', N'Synchronisationen', N'sFilename', 'DATEI'),
  (N'Personal', N'GehaltsEmpfaenger', N'sName', 'NAME'),
  (N'Personal', N'GehaltsEmpfaenger', N'sStraße', 'ADR'),
  (N'Personal', N'GehaltsEmpfaenger', N'sPLZ', 'PLZ'),
  (N'Personal', N'GehaltsEmpfaenger', N'sOrt', 'ADR'),
  (N'Personal', N'GehaltsEmpfaenger', N'sTelefon', 'TEL'),
  (N'Personal', N'GehaltsEmpfaenger', N'sBemerkung', 'TEXT'),
  (N'Personal', N'GehaltsEmpfaenger', N'GeburtsDatum', 'LEER'),
  (N'Personal', N'GehaltsEmpfaenger', N'sArbeitsplatz', 'USER'),
  (N'Personal', N'GehaltsEmpfaenger', N'cStundensatz', 'LEER'),
  (N'Personal', N'GehaltsEmpfaenger', N'sVorname', 'NAME'),
  (N'Personal', N'LizenzenZuweisung', N'sComputer', 'USER'),
  (N'Personal', N'LizenzenZuweisung', N'sSmbUser', 'USER'),
  (N'Personal', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Personal', N'LogDBAction', N'sRechner', 'USER'),
  (N'Personal', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Personal', N'LogPersAction', N'sInfo', 'TEXT'),
  (N'Personal', N'LogPersAction', N'sRechner', 'USER'),
  (N'Personal', N'LogPersAction', N'sSMBUser', 'USER'),
  (N'Personal', N'LohnEmpfaenger', N'sStraße', 'ADR'),
  (N'Personal', N'LohnEmpfaenger', N'sPLZ', 'PLZ'),
  (N'Personal', N'LohnEmpfaenger', N'sBemerkung', 'TEXT'),
  (N'Personal', N'LohnEmpfaenger', N'GeburtsDatum', 'LEER'),
  (N'Personal', N'LohnEmpfaenger', N'sZeiterfassungsId', 'USER'),
  (N'Personal', N'LohnEmpfaenger', N'sZusatz', 'ADR'),
  (N'Personal', N'LohnEmpfaenger', N'sArbeitsplatz', 'USER'),
  (N'Personal', N'LohnEmpfaenger', N'BACKUP_Minutenlohn', 'LEER'),
  (N'Personal', N'LohnEmpfaenger', N'sSMBUser', 'USER'),
  (N'Personal', N'LohnEmpfaenger', N'sTelefon', 'TEL'),
  (N'Personal', N'LohnEmpfaenger', N'sEmail', 'MAIL'),
  (N'Personal', N'LohnEmpfaenger', N'sSachbearbeiter', 'NAME'),
  (N'Personal', N'LohnEmpfaenger', N'sSachbearbeiterKuerzel', 'NAME'),
  (N'Personal', N'LohnEmpfaenger', N'sMobil', 'TEL'),
  (N'Personal', N'LohnEmpfaenger', N'sName', 'NAME'),
  (N'Personal', N'LohnEmpfaenger', N'sOrt', 'ADR'),
  (N'Personal', N'LohnEmpfaenger', N'Passwort', 'LEER'),
  (N'Personal', N'LohnEmpfaenger', N'sVorname', 'NAME'),
  (N'Personal', N'LohnEmpfaenger', N'sSachbearbeiterTelefon', 'TEL'),
  (N'Personal', N'LohnEmpfaenger', N'sSachbearbeiterMobil', 'TEL'),
  (N'Personal', N'LohnEmpfaenger', N'sSachbearbeiterFax', 'TEL'),
  (N'Personal', N'LohnEmpfaenger', N'sSachbearbeiterEmail', 'MAIL'),
  (N'Personal', N'LohnEmpfaenger', N'cStundenLohn', 'LEER'),
  (N'Personal', N'LohnEmpfaenger', N'sVotingDBPasswordHash', 'LEER'),
  (N'Personal', N'LohnEmpfaenger', N'sZendeskUserID', 'USER'),
  (N'Personal', N'LohnEmpfaenger', N'sEncryptionKey', 'LEER'),
  (N'Personal', N'LohnEmpfaenger', N'sCrmUsername', 'USER'),
  (N'Personal', N'LohnEmpfaenger', N'sCrmPassword', 'LEER'),
  (N'Personal', N'MandantenMitarbeiterIDs', N'sAwsAccessKeyID', 'LEER'),
  (N'Personal', N'MandantenMitarbeiterIDs', N'sAwsSecretAccessKey', 'LEER'),
  (N'Personal', N'MobileLizenzenZuweisung', N'sSmbUser', 'USER'),
  (N'Personal', N'MobileLizenzenZuweisung', N'sComputer', 'USER'),
  (N'Personal', N'MobileUnits', N'sMobileUnitName', 'NAME'),
  (N'Personal', N'MobileUnits', N'sMobileUnitUserName', 'NAME'),
  (N'Personal', N'MobileUnits', N'sXMLInfo', 'TEXT'),
  (N'Personal', N'Sperrungen', N'sUserName', 'USER'),
  (N'Personal', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Personal', N'Zugriff', N'sUser', 'USER'),
  (N'Positionen', N'AngPos_Material', N'sHinweistext', 'TEXT'),
  (N'Positionen', N'AufPos', N'sBemerkung', 'TEXT'),
  (N'Positionen', N'AufPos_Massketten', N'sBemerkung', 'TEXT'),
  (N'Positionen', N'Bestellwesen_Positionen', N'sBemerkung', 'TEXT'),
  (N'Positionen', N'DigiArbeitsplaene', N'sMA', 'NAME'),
  (N'Positionen', N'DigiAuftraege', N'sProjekt', 'ADR'),
  (N'Positionen', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Positionen', N'LogDBAction', N'sRechner', 'USER'),
  (N'Positionen', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Positionen', N'Sperrungen', N'sUserName', 'USER'),
  (N'Positionen', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Positionen', N'Zugriff', N'sUser', 'USER'),
  (N'Projekte', N'Anlagen', N'sStandortInfo', 'TEXT'),
  (N'Projekte', N'Anlagen', N'sStandortTelefon', 'TEL'),
  (N'Projekte', N'Anlagen', N'sStandortAnsprechpartner', 'NAME'),
  (N'Projekte', N'Belegnummern', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Bestellwesen', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Bestellwesen', N'sSMBUser', 'USER'),
  (N'Projekte', N'Bestellwesen', N'sArbeitsplatz', 'USER'),
  (N'Projekte', N'Bestellwesen', N'sAusgegebenAnName', 'NAME'),
  (N'Projekte', N'Bestellwesen', N'sRueckgabeDurchName', 'NAME'),
  (N'Projekte', N'BeteiligungsZuordnungen', N'sRechner', 'USER'),
  (N'Projekte', N'BeteiligungsZuordnungen', N'sSMBUser', 'USER'),
  (N'Projekte', N'Briefe', N'sPfad', 'DATEI'),
  (N'Projekte', N'Briefe', N'sSMBUser', 'USER'),
  (N'Projekte', N'Briefe', N'sKunde', 'NAME'),
  (N'Projekte', N'Briefe', N'sTitel', 'NAME'),
  (N'Projekte', N'Briefe', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Briefe', N'sAutor', 'NAME'),
  (N'Projekte', N'Briefe Historie', N'sSMBUser', 'USER'),
  (N'Projekte', N'Briefe Historie', N'sRechner', 'USER'),
  (N'Projekte', N'Briefe Historie', N'sKunde', 'NAME'),
  (N'Projekte', N'Bücher', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Bücher', N'sXMLInfo', 'TEXT'),
  (N'Projekte', N'Bücher', N'sCalcBetreffzeile1', 'ADR'),
  (N'Projekte', N'Bücher', N'sCalcBetreffzeile2', 'ADR'),
  (N'Projekte', N'Bücher', N'sCalcBetreffzeile3', 'ADR'),
  (N'Projekte', N'Bücher', N'sKunde', 'NAME'),
  (N'Projekte', N'Bücher', N'sFreigabeDurchSMBUser', 'USER'),
  (N'Projekte', N'Bücher', N'sDateiname', 'DATEI'),
  (N'Projekte', N'Bücher', N'sNachtext', 'TEXT'),
  (N'Projekte', N'Bücher', N'sProjekt', 'ADR'),
  (N'Projekte', N'Bücher', N'sKundeXml', 'LEER'),
  (N'Projekte', N'Bücher', N'sPlanungXml', 'LEER'),
  (N'Projekte', N'Bücher', N'sObjektXml', 'LEER'),
  (N'Projekte', N'Bücher', N'sAutor', 'NAME'),
  (N'Projekte', N'Bücher', N'sLeistungsempfaengerXml', 'LEER'),
  (N'Projekte', N'Bücher Historie', N'sSMBUser', 'USER'),
  (N'Projekte', N'Bücher Historie', N'sRechner', 'USER'),
  (N'Projekte', N'DokumentenManagement', N'sAltZuweisung', 'TEXT'),
  (N'Projekte', N'DokumentenManagement', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'DokumentenManagement', N'sXMLInfo', 'TEXT'),
  (N'Projekte', N'DokumentenManagement', N'sAltAbsender', 'NAME'),
  (N'Projekte', N'DokumentenManagement', N'sErsteller', 'NAME'),
  (N'Projekte', N'DokumentenManagement', N'sVolltextSuche', 'TEXT'),
  (N'Projekte', N'DokumentenManagement', N'sSmbUserStorno', 'USER'),
  (N'Projekte', N'DokumentenManagement', N'sArbeitsplatzStorno', 'USER'),
  (N'Projekte', N'DokumentenManagement', N'sStornogrund', 'TEXT'),
  (N'Projekte', N'DokumentenManagement', N'sEInvoiceHtmlVisualization', 'LEER'),
  (N'Projekte', N'DokumentenManagement_Gutschriften', N'sVerwendungszweck', 'TEXT'),
  (N'Projekte', N'DokumentenManagement_Gutschriften', N'sSmbUser', 'USER'),
  (N'Projekte', N'DokumentenManagement_Gutschriftverrechnungen', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'DokumentenManagement_Gutschriftverrechnungen', N'sSmbUser', 'USER'),
  (N'Projekte', N'DokumentenManagement_Gutschriftverrechnungen', N'sArbeitsplatz', 'USER'),
  (N'Projekte', N'DokumentenManagement_Revision', N'sMemo', 'TEXT'),
  (N'Projekte', N'DokumentenManagement_Stempel', N'sComputer', 'USER'),
  (N'Projekte', N'DokumentenManagement_Stempel', N'sImageBase64', 'LEER'),
  (N'Projekte', N'DokumentenManagement_Stempel', N'sSmbUser', 'USER'),
  (N'Projekte', N'Dokumentenmanagement_Splits', N'sAltZuweisung', 'TEXT'),
  (N'Projekte', N'Dokumentenmanagement_Splits', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Dokumentenmanagement_Splits', N'sXMLInfo', 'TEXT'),
  (N'Projekte', N'Dokumentenmanagement_Splits', N'sCalcLable', 'NAME'),
  (N'Projekte', N'Dokumentenmanagement_Splits', N'sSchlagwortSuche', 'TEXT'),
  (N'Projekte', N'EdifactBelege', N'sSourceFileName', 'DATEI'),
  (N'Projekte', N'EdifactBelege', N'sOriginalXmlInfo', 'LEER'),
  (N'Projekte', N'EdifactBelege_Adressen', N'sName', 'NAME'),
  (N'Projekte', N'EdifactBelege_Adressen', N'sTelefon', 'TEL'),
  (N'Projekte', N'EdifactBelege_Adressen', N'sStrasse', 'ADR'),
  (N'Projekte', N'EdifactBelege_Adressen', N'sOrt', 'ADR'),
  (N'Projekte', N'EdifactBelege_Adressen', N'sPLZ', 'PLZ'),
  (N'Projekte', N'EdifactBelege_Gutschriftanforderungen', N'sSMBUserAngefordert', 'USER'),
  (N'Projekte', N'EdifactBelege_Gutschriftanforderungen', N'sRechnerAngefordert', 'USER'),
  (N'Projekte', N'EdifactBelege_Gutschriftanforderungen', N'sSMBUserErledigt', 'USER'),
  (N'Projekte', N'EdifactBelege_Gutschriftanforderungen', N'sRechnerErledigt', 'USER'),
  (N'Projekte', N'EdifactBelege_Gutschriftanforderungen', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Eingangsbelege', N'sBankkontoInhaber', 'NAME'),
  (N'Projekte', N'Eingangsbelege', N'sBLZ', 'LEER'),
  (N'Projekte', N'Eingangsbelege', N'sIban', 'LEER'),
  (N'Projekte', N'Eingangsbelege', N'sSwift', 'LEER'),
  (N'Projekte', N'Eingangsbelege', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Eingangsbelege', N'sMemo', 'TEXT'),
  (N'Projekte', N'Eingangsbelege', N'sSMBUserAufgenommen', 'USER'),
  (N'Projekte', N'Eingangsbelege', N'sSMBUserGeaendert', 'USER'),
  (N'Projekte', N'Eingangsbelege', N'sBankkontoNr', 'LEER'),
  (N'Projekte', N'Eingangsbelege_Kontierung', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Eingangsbelege_Kontierung', N'sMemo', 'TEXT'),
  (N'Projekte', N'Eingangsbelege_Kontierung', N'sBelegtext', 'TEXT'),
  (N'Projekte', N'Fibu Übergabeprotokoll', N'sBelegtext', 'TEXT'),
  (N'Projekte', N'Fibu Übergabeprotokoll', N'sRechner', 'USER'),
  (N'Projekte', N'Fibu Übergabeprotokoll', N'sSMBUser', 'USER'),
  (N'Projekte', N'Historie_Projektabschluss', N'sSMBUser', 'USER'),
  (N'Projekte', N'Historie_Projektabschluss', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'IdsArchiv', N'sBuchtext', 'TEXT'),
  (N'Projekte', N'IdsArchiv', N'sRechner', 'USER'),
  (N'Projekte', N'IdsArchiv', N'sSMBUser', 'USER'),
  (N'Projekte', N'Kassen', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Kassen', N'sRechner', 'USER'),
  (N'Projekte', N'Kassen', N'sSMBUser', 'USER'),
  (N'Projekte', N'KassenFremdbelegNummernkreise', N'sRechner', 'USER'),
  (N'Projekte', N'KassenFremdbelegNummernkreise', N'sSMBUser', 'USER'),
  (N'Projekte', N'KassenTagesabschluesse', N'sSMBUser', 'USER'),
  (N'Projekte', N'KassenTagesabschluesse', N'sRechner', 'USER'),
  (N'Projekte', N'Kassenjournal', N'sRechner', 'USER'),
  (N'Projekte', N'Kassenjournal', N'sSMBUser', 'USER'),
  (N'Projekte', N'Kassenvorgang', N'sArbeitsplatz', 'USER'),
  (N'Projekte', N'Kontobewegung', N'sName', 'NAME'),
  (N'Projekte', N'Kontobewegung', N'sVermerk', 'TEXT'),
  (N'Projekte', N'Kontobewegung', N'sAutor', 'NAME'),
  (N'Projekte', N'Kontobewegung', N'sVerwendungszweck', 'TEXT'),
  (N'Projekte', N'Kontobewegung', N'sHiddenGrund', 'TEXT'),
  (N'Projekte', N'Kontobewegung', N'sEndToEndID', 'LEER'),
  (N'Projekte', N'Kontobewegung', N'sBIC', 'LEER'),
  (N'Projekte', N'Kontobewegung', N'sIBAN', 'LEER'),
  (N'Projekte', N'Kontobewegung', N'sKontoInhaber', 'NAME'),
  (N'Projekte', N'Kontobewegung', N'sMandatsreferenz', 'LEER'),
  (N'Projekte', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Projekte', N'LogDBAction', N'sRechner', 'USER'),
  (N'Projekte', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Projekte', N'LogPrjAction', N'sRechner', 'USER'),
  (N'Projekte', N'LogPrjAction', N'sSMBUser', 'USER'),
  (N'Projekte', N'LogPrjAction', N'sInfo', 'TEXT'),
  (N'Projekte', N'Materialanforderungen', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Materialanforderungen', N'sSMBUser', 'USER'),
  (N'Projekte', N'Materialanforderungen', N'sRechner', 'USER'),
  (N'Projekte', N'Medienkatalog', N'sRechner', 'USER'),
  (N'Projekte', N'Medienkatalog', N'sSMBUser', 'USER'),
  (N'Projekte', N'Medienkatalog', N'sExportierterDateiname', 'DATEI'),
  (N'Projekte', N'Medienkatalog_Historie', N'sRechner', 'USER'),
  (N'Projekte', N'Medienkatalog_Historie', N'sSMBUser', 'USER'),
  (N'Projekte', N'Medienkatalog_Position', N'sRechner', 'USER'),
  (N'Projekte', N'Medienkatalog_Position', N'sSMBUser', 'USER'),
  (N'Projekte', N'Medienkatalog_Position', N'sDateiname', 'DATEI'),
  (N'Projekte', N'Medienkatalog_Position_Medien', N'sFileName', 'DATEI'),
  (N'Projekte', N'Medienkatalog_Position_Medien', N'sSourceFileName', 'DATEI'),
  (N'Projekte', N'Medienkatalog_Position_Medien', N'sRechner', 'USER'),
  (N'Projekte', N'Medienkatalog_Position_Medien', N'sSMBUser', 'USER'),
  (N'Projekte', N'Objektpreis', N'sSMBUser', 'USER'),
  (N'Projekte', N'Objektpreis', N'sArbeitsplatz', 'USER'),
  (N'Projekte', N'Plaene', N'sRechner', 'USER'),
  (N'Projekte', N'Plaene', N'sSMBUser', 'USER'),
  (N'Projekte', N'Plaene', N'sExportierterDateiname', 'DATEI'),
  (N'Projekte', N'Plaene', N'sAwsKeyName', 'DATEI'),
  (N'Projekte', N'Plaene', N'sAwsThumbnailKeyName', 'DATEI'),
  (N'Projekte', N'Plattenliste_Bauteile', N'sName2', 'NAME'),
  (N'Projekte', N'Plattenliste_Positionen', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Projekt Info', N'sRKurz', 'NAME'),
  (N'Projekte', N'Projekt Info', N'sR1', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sR2', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sR3', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sR4', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sR5', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sR6', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sRTelefon', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sRMobil', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sRPrivat', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sOKurz', 'NAME'),
  (N'Projekte', N'Projekt Info', N'sO1', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sO2', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sO3', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sO4', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sO5', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sO6', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sOTelefon', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sOMobil', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sOPrivat', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sPKurz', 'NAME'),
  (N'Projekte', N'Projekt Info', N'sP1', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sP2', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sP3', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sP4', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sP5', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sP6', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sPTelefon', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sPMobil', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sPPrivat', 'TEL'),
  (N'Projekte', N'Projekt Info', N'sBetreff1', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sBetreff2', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sBetreff3', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sR7', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sO7', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sP7', 'ADR'),
  (N'Projekte', N'Projekt Info', N'sLKurz', 'NAME'),
  (N'Projekte', N'ProjektAttachements', N'sSourcePath', 'DATEI'),
  (N'Projekte', N'ProjektAttachements', N'sDestPath', 'DATEI'),
  (N'Projekte', N'Projekte', N'sBeschreibung', 'TEXT'),
  (N'Projekte', N'Projekte', N'sObjWegbeschreibung', 'TEXT'),
  (N'Projekte', N'Projekte', N'sObjAnsprechpartner', 'NAME'),
  (N'Projekte', N'Projekte', N'sObjMAInfo', 'TEXT'),
  (N'Projekte', N'Projekte', N'sMemo', 'TEXT'),
  (N'Projekte', N'Projekte', N'sProjektzweigBezeichnung', 'ADR'),
  (N'Projekte', N'Projekte', N'sBaustelle', 'ADR'),
  (N'Projekte', N'Projekte', N'sObjTelefon', 'TEL'),
  (N'Projekte', N'Projekte', N'sProjektHinweis', 'TEXT'),
  (N'Projekte', N'Projekte', N'sBauvorhaben', 'ADR'),
  (N'Projekte', N'Projekte', N'sAuftragErteiltDurch', 'NAME'),
  (N'Projekte', N'Projekte', N'sProjekt', 'ADR'),
  (N'Projekte', N'Projekte', N'sAutor', 'NAME'),
  (N'Projekte', N'Rapport', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Rapport', N'sRechner', 'USER'),
  (N'Projekte', N'Rapport', N'sSmbUser', 'USER'),
  (N'Projekte', N'Rapport_Positionen', N'sBemerkung', 'TEXT'),
  (N'Projekte', N'Rapport_Positionen', N'sRechner', 'USER'),
  (N'Projekte', N'Rapport_Positionen', N'sSmbUser', 'USER'),
  (N'Projekte', N'RessourcenEinteilung', N'sItemText', 'TEXT'),
  (N'Projekte', N'Sperrungen', N'sUserName', 'USER'),
  (N'Projekte', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Projekte', N'Wartungstermine', N'sMemo', 'TEXT'),
  (N'Projekte', N'Zahlungsplan', N'sVerwendungszweck', 'TEXT'),
  (N'Projekte', N'Zahlungsplan', N'sEndToEndID', 'LEER'),
  (N'Projekte', N'Zahlungsplan', N'sRechnerExportiert', 'USER'),
  (N'Projekte', N'Zahlungsplan', N'sSmbUserExportiert', 'USER'),
  (N'Projekte', N'Zugriff', N'sUser', 'USER'),
  (N'Projekte', N'ZuordnungKTOBewegung', N'sBemerkung', 'TEXT'),
  (N'Ressourcen', N'Bewegungshistorie', N'sArbeitsplatz', 'USER'),
  (N'Ressourcen', N'Bewegungshistorie', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Bewegungshistorie', N'sBemerkung', 'TEXT'),
  (N'Ressourcen', N'FAQ', N'sRechner', 'USER'),
  (N'Ressourcen', N'FAQ', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Ressourcen', N'LogDBAction', N'sRechner', 'USER'),
  (N'Ressourcen', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'LogRessourceAction', N'sRechner', 'USER'),
  (N'Ressourcen', N'LogRessourceAction', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Ressourcen', N'sArbeitsplatz', 'USER'),
  (N'Ressourcen', N'Ressourcen', N'sBeschreibung', 'TEXT'),
  (N'Ressourcen', N'Ressourcen', N'sEingriffErforderlichGrund', 'TEXT'),
  (N'Ressourcen', N'Ressourcen', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Ressourcen_Aktionen', N'sBemerkung', 'TEXT'),
  (N'Ressourcen', N'Ressourcen_Aktionen', N'sRechner', 'USER'),
  (N'Ressourcen', N'Ressourcen_Aktionen', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Ressourcen_Reservierungen', N'sBemerkung', 'TEXT'),
  (N'Ressourcen', N'Ressourcen_Reservierungen', N'sRechner', 'USER'),
  (N'Ressourcen', N'Ressourcen_Reservierungen', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Ressourcen_Zaehlerstaende', N'sBemerkung', 'TEXT'),
  (N'Ressourcen', N'Ressourcen_Zaehlerstaende', N'sRechner', 'USER'),
  (N'Ressourcen', N'Ressourcen_Zaehlerstaende', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Ressourcenklassen', N'sArbeitsplatz', 'USER'),
  (N'Ressourcen', N'Ressourcenklassen', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Sets', N'sArbeitsplatz', 'USER'),
  (N'Ressourcen', N'Sets', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Termine', N'sArbeitsplatz', 'USER'),
  (N'Ressourcen', N'Termine', N'sBeschreibung', 'TEXT'),
  (N'Ressourcen', N'Termine', N'sName', 'NAME'),
  (N'Ressourcen', N'Termine', N'sSMBUser', 'USER'),
  (N'Ressourcen', N'Termine', N'sAdressePruefer', 'NAME'),
  (N'Sperrungen', N'Sperrungen', N'sComputer', 'USER'),
  (N'Sperrungen', N'Sperrungen', N'sProcessPath', 'USER'),
  (N'Sperrungen', N'Sperrungen', N'sSmbUser', 'USER'),
  (N'Sperrungen', N'Sperrungen', N'sToken', 'LEER'),
  (N'Stammdaten', N'AdrPreise', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Floskeltexte', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Formeln', N'sUser', 'USER'),
  (N'Stammdaten', N'Gefaehrdungshinweise', N'sRechner', 'USER'),
  (N'Stammdaten', N'Gefaehrdungshinweise', N'sSMBUser', 'USER'),
  (N'Stammdaten', N'Geraete', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Geraete', N'sAutor', 'NAME'),
  (N'Stammdaten', N'Inventurpositionen', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Inventurpositionen', N'sSmbUser', 'USER'),
  (N'Stammdaten', N'Inventurpositionen', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Inventurvorgang', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Inventurvorgang', N'sMemo', 'TEXT'),
  (N'Stammdaten', N'Inventurvorgang', N'sSmbUser', 'USER'),
  (N'Stammdaten', N'Inventurvorgang', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Jumbo', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Jumbo', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'LMaterial', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'LMaterial', N'sNotiz', 'TEXT'),
  (N'Stammdaten', N'LWLayouts', N'sUser', 'USER'),
  (N'Stammdaten', N'Lagerplaetze', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Leistungstexte', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Leistungstexte', N'sNotiz', 'TEXT'),
  (N'Stammdaten', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Stammdaten', N'LogDBAction', N'sRechner', 'USER'),
  (N'Stammdaten', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Stammdaten', N'LogStammAction', N'sRechner', 'USER'),
  (N'Stammdaten', N'LogStammAction', N'sSMBUser', 'USER'),
  (N'Stammdaten', N'LohnInfo', N'sZusatz', 'ADR'),
  (N'Stammdaten', N'MatLieferInfo_LIdx', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'MatLieferInfo_LIdx', N'sFirma', 'NAME'),
  (N'Stammdaten', N'MatLieferInfo_MIdx', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'MatLieferInfo_MIdx', N'sFirma', 'NAME'),
  (N'Stammdaten', N'Material', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Material', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Material', N'sNotiz', 'TEXT'),
  (N'Stammdaten', N'Material_IdsEinheiten', N'sRechner', 'USER'),
  (N'Stammdaten', N'Material_IdsEinheiten', N'sSMBUser', 'USER'),
  (N'Stammdaten', N'Material_Preishistorie', N'sFirma', 'NAME'),
  (N'Stammdaten', N'Material_Preishistorie', N'sSMBUser', 'USER'),
  (N'Stammdaten', N'Material_Preishistorie', N'sRechner', 'USER'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung01', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung02', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung03', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung04', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung05', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung06', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung07', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung08', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung09', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkung10', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkungTxt01', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkungTxt02', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sBemerkungTxt03', 'TEXT'),
  (N'Stammdaten', N'Messwerte', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'MsdSets', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'MsdSets', N'sSMBUser', 'USER'),
  (N'Stammdaten', N'QualitaetspruefungWareneingang', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'QualitaetspruefungWareneingang', N'sGeprueftDurch', 'NAME'),
  (N'Stammdaten', N'SQLFilter', N'sUser', 'USER'),
  (N'Stammdaten', N'SerienNr', N'sOrt', 'ADR'),
  (N'Stammdaten', N'SerienNr', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung01', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung02', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung03', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung04', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung05', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung06', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung07', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung08', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung09', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkung10', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkungTxt01', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkungTxt02', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sBemerkungTxt03', 'TEXT'),
  (N'Stammdaten', N'SerienNrKreis', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Sets', N'sSMBUser', 'USER'),
  (N'Stammdaten', N'Sets', N'sArbeitsplatz', 'USER'),
  (N'Stammdaten', N'Sperrungen', N'sUserName', 'USER'),
  (N'Stammdaten', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Stammdaten', N'StandardArbeitspakete', N'sAutor', 'NAME'),
  (N'Stammdaten', N'StandardArbeitspakete', N'sMemo', 'TEXT'),
  (N'Stammdaten', N'StandardArbeitspakete', N'sSmsMemo', 'TEXT'),
  (N'Stammdaten', N'ToolInfo', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Verzeichnisse', N'sBemerkung', 'TEXT'),
  (N'Stammdaten', N'Zugriff', N'sUser', 'USER'),
  (N'Statistik', N'Historie Bücher', N'sKunde', 'NAME'),
  (N'Statistik', N'Leistung', N'sKunde', 'NAME'),
  (N'Statistik', N'Leistung', N'sProjekt', 'ADR'),
  (N'Statistik', N'Log Verdichtung', N'sSMBUser', 'USER'),
  (N'Statistik', N'Log Verdichtung', N'sRechner', 'USER'),
  (N'Statistik', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Statistik', N'LogDBAction', N'sRechner', 'USER'),
  (N'Statistik', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Statistik', N'Material', N'sKunde', 'NAME'),
  (N'Statistik', N'Material', N'sProjekt', 'ADR'),
  (N'Statistik', N'Personal', N'sKunde', 'NAME'),
  (N'Statistik', N'Personal', N'sProjekt', 'ADR'),
  (N'Statistik', N'Projektkosten verdichtet', N'sGraphLable', 'TEXT'),
  (N'Statistik', N'ProtokollLagerbewegungen', N'sUser', 'USER'),
  (N'Statistik', N'Sperrungen', N'sUserName', 'USER'),
  (N'Statistik', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Statistik', N'Zugriff', N'sUser', 'USER'),
  (N'Telefonie', N'Anrufe', N'sNotiz', 'TEXT'),
  (N'Telefonie', N'Anrufe', N'sGesprochenMit', 'NAME'),
  (N'Telefonie', N'Anrufe', N'sMSN', 'TEL'),
  (N'Telefonie', N'Anrufe', N'sMSN Intern', 'TEL'),
  (N'Telefonie', N'AnrufeUnbekannterMSN', N'sMSN', 'TEL'),
  (N'Telefonie', N'AnrufeUnbekannterMSN', N'sInfoTool', 'TEXT'),
  (N'Telefonie', N'AnrufeUnbekannterMSN', N'sInfoToolXML', 'TEXT'),
  (N'Telefonie', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Telefonie', N'LogDBAction', N'sRechner', 'USER'),
  (N'Telefonie', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Telefonie', N'MSN', N'sMSN', 'TEL'),
  (N'Telefonie', N'MSN', N'sTeilnehmer', 'NAME'),
  (N'Telefonie', N'MSN intern', N'sMSN', 'TEL'),
  (N'Telefonie', N'MSN intern', N'sTeilnehmer', 'NAME'),
  (N'Telefonie', N'Sperrungen', N'sUserName', 'USER'),
  (N'Telefonie', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Telefonie', N'Zugriff', N'sUser', 'USER'),
  (N'Workflow', N'Calls', N'sBetreff', 'ADR'),
  (N'Workflow', N'Calls', N'sGespraechspartner', 'NAME'),
  (N'Workflow', N'Calls', N'sMemo', 'TEXT'),
  (N'Workflow', N'DefEventTypes', N'sBemerkung', 'TEXT'),
  (N'Workflow', N'EventHandler', N'sXmlInfo', 'TEXT'),
  (N'Workflow', N'EventHandler', N'sSMBUser', 'USER'),
  (N'Workflow', N'EventHandler', N'sArbeitsplatz', 'USER'),
  (N'Workflow', N'LogDBAction', N'sSMBUser', 'USER'),
  (N'Workflow', N'LogDBAction', N'sRechner', 'USER'),
  (N'Workflow', N'LogDBAction', N'sInfo', 'TEXT'),
  (N'Workflow', N'Notes', N'sText', 'TEXT'),
  (N'Workflow', N'Sperrungen', N'sUserName', 'USER'),
  (N'Workflow', N'Sperrungen', N'sComputerName', 'USER'),
  (N'Workflow', N'Tasks', N'sTask', 'TEXT'),
  (N'Workflow', N'Tasks', N'sTaskResult', 'TEXT'),
  (N'Workflow', N'WorkflowEvents', N'sCalcLabel', 'NAME'),
  (N'Workflow', N'WorkflowEvents', N'sSmbUserAufgenommen', 'USER'),
  (N'Workflow', N'WorkflowEvents', N'sSmbUserGeaendert', 'USER'),
  (N'Workflow', N'WorkflowEvents', N'sXmlInfo', 'TEXT');

DECLARE @leeren TABLE (modul sysname, tabelle sysname);
INSERT @leeren VALUES
  (N'Mitschreibung', N'Mitarbeiterortungen');

-- Spalteninformationen aus allen betroffenen DBs holen.
DECLARE @db sysname, @tab sysname, @proc nvarchar(300), @sql nvarchar(max), @n int;
DECLARE dbs CURSOR LOCAL FAST_FORWARD FOR
  SELECT DISTINCT N'WinWorker_' + modul + @suffix FROM #regeln;
OPEN dbs;
FETCH NEXT FROM dbs INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF DB_ID(@db) IS NULL
    PRINT N'übersprungen (DB fehlt): ' + @db;
  ELSE
  BEGIN
    SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
    INSERT #spalten
      EXEC @proc N'SELECT DB_NAME(), t.name, c.name, ty.name, c.max_length, c.is_nullable, c.is_computed
        FROM sys.tables AS t
        JOIN sys.columns AS c ON c.object_id = t.object_id
        JOIN sys.types AS ty ON ty.user_type_id = c.user_type_id
        WHERE t.schema_id = SCHEMA_ID(N''dbo'')';
  END;
  FETCH NEXT FROM dbs INTO @db;
END;
CLOSE dbs;
DEALLOCATE dbs;

-- Regeln ohne passende Spalte melden (andere WinWorker-Version).
DECLARE @fehlt nvarchar(max);
DECLARE f CURSOR LOCAL FAST_FORWARD FOR
  SELECT r.modul + N'.' + r.tabelle + N'.' + r.spalte FROM #regeln AS r
  WHERE DB_ID(N'WinWorker_' + r.modul + @suffix) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM #spalten AS s WHERE s.db = N'WinWorker_' + r.modul + @suffix
                    AND s.tabelle = r.tabelle COLLATE DATABASE_DEFAULT AND s.spalte = r.spalte COLLATE DATABASE_DEFAULT)
  ORDER BY 1;
OPEN f;
FETCH NEXT FROM f INTO @fehlt;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT N'übersprungen (Spalte fehlt): ' + @fehlt;
  FETCH NEXT FROM f INTO @fehlt;
END;
CLOSE f;
DEALLOCATE f;

-- Pro Tabelle ein UPDATE mit allen Regeln dieser Tabelle.
DECLARE @spalte sysname, @typ sysname, @len int, @nullable bit, @art varchar(10);
DECLARE @c nvarchar(300), @src nvarchar(600), @hb nvarchar(1000), @h nvarchar(1200), @leer nvarchar(100),
        @v nvarchar(max), @prefix nvarchar(20), @set nvarchar(max), @arten nvarchar(400), @istText bit;

DECLARE tabs CURSOR LOCAL FAST_FORWARD FOR
  SELECT DISTINCT s.db, s.tabelle
  FROM #regeln AS r
  JOIN #spalten AS s ON s.db = N'WinWorker_' + r.modul + @suffix
    AND s.tabelle = r.tabelle COLLATE DATABASE_DEFAULT AND s.spalte = r.spalte COLLATE DATABASE_DEFAULT
  WHERE s.is_computed = 0
  ORDER BY s.db, s.tabelle;
OPEN tabs;
FETCH NEXT FROM tabs INTO @db, @tab;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @set = N'';
  SET @arten = N'';
  DECLARE cols CURSOR LOCAL FAST_FORWARD FOR
    SELECT s.spalte, s.typ,
      CASE WHEN s.max_length = -1 THEN -1 WHEN s.typ IN (N'nchar', N'nvarchar') THEN s.max_length / 2 ELSE s.max_length END,
      s.is_nullable, r.art
    FROM #regeln AS r
    JOIN #spalten AS s ON s.db = N'WinWorker_' + r.modul + @suffix
      AND s.tabelle = r.tabelle COLLATE DATABASE_DEFAULT AND s.spalte = r.spalte COLLATE DATABASE_DEFAULT
    WHERE s.db = @db AND s.tabelle = @tab AND s.is_computed = 0
    ORDER BY s.spalte;
  OPEN cols;
  FETCH NEXT FROM cols INTO @spalte, @typ, @len, @nullable, @art;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    SET @c = QUOTENAME(@spalte);
    SET @istText = CASE WHEN @typ IN (N'char', N'varchar', N'nchar', N'nvarchar', N'text', N'ntext') THEN 1 ELSE 0 END;
    IF @typ IN (N'text', N'ntext') SET @len = -1;
    SET @leer = CASE
      WHEN @nullable = 1 THEN N'NULL'
      WHEN @istText = 1 THEN N''''''
      WHEN @typ IN (N'date', N'datetime', N'datetime2', N'smalldatetime', N'datetimeoffset') THEN N'''19000101'''
      WHEN @typ IN (N'binary', N'varbinary', N'image') THEN N'0x'
      WHEN @typ = N'uniqueidentifier' THEN N'''00000000-0000-0000-0000-000000000000'''
      ELSE N'0' END;
    -- 3900 Zeichen: HASHBYTES nimmt vor SQL Server 2016 höchstens 8000 Byte (inkl. Salz).
    SET @src = N'CAST(SUBSTRING(' + @c + N', 1, 3900) AS nvarchar(3900))';
    SET @hb = N'HASHBYTES(''SHA2_256'', @salt + UPPER(LTRIM(RTRIM(' + @src + N'))))';
    SET @h = N'CONVERT(varchar(64), ' + @hb + N', 2)';

    IF @art = 'LEER' OR @istText = 0
      SET @v = @leer;
    ELSE
    BEGIN
      SET @v = CASE @art
        WHEN 'TEXT' THEN CASE WHEN @len = -1 OR @len >= 12 THEN N'''anonymisiert''' ELSE N'''x''' END
        WHEN 'PLZ'  THEN N'RIGHT(''0000'' + CAST(CONVERT(bigint, CONVERT(binary(4), ' + @hb + N')) % 100000 AS varchar(5)), 5)'
        WHEN 'TEL'  THEN N'''0'' + RIGHT(''00000000'' + CAST(CONVERT(bigint, CONVERT(binary(4), ' + @hb + N')) % 1000000000 AS varchar(9)), 9)'
        WHEN 'MAIL' THEN N'LOWER(LEFT(' + @h + N', 10)) + ''@example.test'''
        ELSE NULL END;
      IF @v IS NULL
      BEGIN
        SET @prefix = CASE
          WHEN @art = 'NAME' THEN N'Name-'
          WHEN @art = 'USER' THEN N'User-'
          WHEN @art = 'DATEI' THEN N'Datei-'
          WHEN @spalte LIKE N'%Ort' THEN N'Ort-'
          WHEN @spalte LIKE N'%Stra%' THEN N'Straße-'
          ELSE N'Adr-' END;
        SET @v = CASE WHEN @len = -1 OR @len >= LEN(@prefix) + 8
          THEN N'N''' + @prefix + N''' + LEFT(' + @h + N', 12)'
          ELSE @h END;
      END;
      IF @len <> -1 SET @v = N'LEFT(' + @v + N', ' + CAST(@len AS nvarchar(10)) + N')';
      SET @v = N'CASE WHEN ' + @c + N' IS NULL OR DATALENGTH(' + @c + N') = 0 THEN ' + @c + N' ELSE ' + @v + N' END';
    END;

    SET @set += CASE WHEN @set = N'' THEN N'' ELSE N',' + NCHAR(10) + N'  ' END + @c + N' = ' + @v;
    SET @arten += CASE WHEN @arten = N'' THEN N'' ELSE N', ' END + @spalte + N':' + @art;
    FETCH NEXT FROM cols INTO @spalte, @typ, @len, @nullable, @art;
  END;
  CLOSE cols;
  DEALLOCATE cols;

  SET @sql = N'UPDATE dbo.' + QUOTENAME(@tab) + N' SET' + NCHAR(10) + N'  ' + @set + N';' + NCHAR(10) + N'SET @n = @@ROWCOUNT;';
  IF @apply = 1
  BEGIN
    SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
    EXEC @proc @sql, N'@salt nvarchar(36), @n int OUTPUT', @salt = @salt, @n = @n OUTPUT;
    PRINT N'OK [' + @db + N'].' + @tab + N': ' + CAST(@n AS nvarchar(20)) + N' Zeilen (' + @arten + N')';
  END
  ELSE
    PRINT N'würde ändern [' + @db + N'].' + @tab + N': ' + @arten;
  FETCH NEXT FROM tabs INTO @db, @tab;
END;
CLOSE tabs;
DEALLOCATE tabs;

-- Tabellen mit Standortdaten leeren.
DECLARE l CURSOR LOCAL FAST_FORWARD FOR SELECT N'WinWorker_' + modul + @suffix, tabelle FROM @leeren;
OPEN l;
FETCH NEXT FROM l INTO @db, @tab;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF OBJECT_ID(QUOTENAME(@db) + N'.dbo.' + QUOTENAME(@tab), N'U') IS NULL
    PRINT N'übersprungen (Tabelle fehlt): ' + @db + N'.' + @tab;
  ELSE IF @apply = 1
  BEGIN
    SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
    SET @sql = N'DELETE FROM dbo.' + QUOTENAME(@tab) + N'; SET @n = @@ROWCOUNT;';
    EXEC @proc @sql, N'@n int OUTPUT', @n = @n OUTPUT;
    PRINT N'OK geleert [' + @db + N'].' + @tab + N': ' + CAST(@n AS nvarchar(20)) + N' Zeilen';
  END
  ELSE
    PRINT N'würde leeren [' + @db + N'].' + @tab;
  FETCH NEXT FROM l INTO @db, @tab;
END;
CLOSE l;
DEALLOCATE l;

PRINT CASE WHEN @apply = 1 THEN N'Fertig. Jetzt den Prüfteil ausführen.' ELSE N'Nur angezeigt. Für die Ausführung @apply = 1 und @bestaetigung setzen.' END;

-- Prüfteil (nach @apply = 1, Mandant ggf. anpassen). Alle Zahlen müssen 0 sein:
--   SELECT
--     (SELECT COUNT(*) FROM [WinWorker_Adressen_Standard].dbo.Kunden WHERE sName NOT LIKE N'Name-%' AND DATALENGTH(sName) > 0) AS kunden_name,
--     (SELECT COUNT(*) FROM [WinWorker_Adressen_Standard].dbo.Kunden WHERE sIBAN IS NOT NULL) AS kunden_iban,
--     (SELECT COUNT(*) FROM [WinWorker_Personal_Standard].dbo.LohnEmpfaenger WHERE sVorname NOT LIKE N'Name-%' AND DATALENGTH(sVorname) > 0) AS ma_vorname,
--     (SELECT COUNT(*) FROM [WinWorker_Personal_Standard].dbo.LohnEmpfaenger WHERE GeburtsDatum IS NOT NULL) AS ma_geburtsdatum,
--     (SELECT COUNT(*) FROM [WinWorker_Projekte_Standard].dbo.Projekte WHERE sBauvorhaben NOT LIKE N'Adr-%' AND DATALENGTH(sBauvorhaben) > 0) AS projekt_bv,
--     (SELECT COUNT(*) FROM [WinWorker_Mitschreibung_Standard].dbo.Mitarbeiterortungen) AS ortungen;
