# WinWorker: Analyse der SQL-Server-Datenbanken

Arbeitsdokument für den Sync-Dienst (`packages/sync-winworker`). Hier landet alles, was wir über die
WinWorker-Datenbanken herausfinden, damit spätere Arbeit nicht bei null anfängt. Entscheidungen
gehören weiterhin in ADRs ([0010](adr/0010-winworker-readonly.md), [0013](adr/0013-winworker-sync-vertrag.md),
[0024](adr/0024-stammdaten-uebernahme.md)); dieses Dokument sammelt Fakten und Befunde.

**Regeln für dieses Dokument:** nur Struktur (Datenbanken, Tabellen, Spalten, Schlüssel, Zeilenzahlen,
Wertebereiche wie Statuscodes). **Keine Inhalte**: keine Namen, Adressen, Telefonnummern, Beispielzeilen
aus echten Daten. WinWorker wird nur gelesen, nie beschrieben.

**Kennzeichnung:** „belegt“ = steht so in der DDL. „Vermutung“ = aus Namen abgeleitet, mit Daten prüfen.

Stand: 2026-12-16 (Quelle: DDL-Export aller 17 `_Standard`-DBs per DBeaver, 413 Tabellen, 5734 Spalten)

## 1. Zugang

| Was | Wert |
|---|---|
| Server | SQL Server im Büro (Version noch erfassen: `SELECT @@VERSION`) |
| Login | `malerHub-sync` (SQL-Login) |
| Rechte | `db_datareader` + `VIEW DEFINITION`, `DENY` auf alles Schreibende, pro DB |
| Geheimnisse | Spalten-`DENY` auf Passwörter/Schlüssel, siehe Abschnitt 6 |
| Freigegeben für | vorerst nur Mandant `Standard` |

Skripte (alle im lokalen SQL-Server-Container getestet, siehe unten):

| Skript | Zweck | Ausführen als |
|---|---|---|
| [`readonly-alle-dbs.sql`](../packages/sync-winworker/sql/readonly-alle-dbs.sql) | Benutzer + Leserechte + DENY Schreiben in allen DBs eines Mandanten | Admin |
| [`readonly-geheimnisse-sperren.sql`](../packages/sync-winworker/sql/readonly-geheimnisse-sperren.sql) | Lesen von Geheimnis-Spalten verbieten | Admin |
| [`schema-inventar.sql`](../packages/sync-winworker/sql/schema-inventar.sql) | Tabellen, Spalten, Schlüssel, Zeilenzahlen (nur Metadaten) | `malerHub-sync` |
| [`testserver-backups-einspielen.sql`](../packages/sync-winworker/sql/testserver-backups-einspielen.sql) | alle `*.dat`-Backups im Ordner `/backup` einspielen (Abschnitt 10) | `sa`, **nur Test-Server** |
| [`anonymisieren-testkopie.sql`](../packages/sync-winworker/sql/anonymisieren-testkopie.sql) | wiederhergestelltes Backup auf eigenem Test-Server pseudonymisieren (Abschnitt 10) | `sa`, **nur Test-Server** |
| [`testserver-stand-sichern.sql`](../packages/sync-winworker/sql/testserver-stand-sichern.sql) | alle WinWorker-DBs als Stand nach `/stand/<Zeit>_<Bezeichnung>/` sichern (Abschnitt 10) | `sa`, **nur Test-Server** |
| [`testserver-stand-zuruecksetzen.sql`](../packages/sync-winworker/sql/testserver-stand-zuruecksetzen.sql) | DBs auf einen gesicherten Stand zurücksetzen (Abschnitt 10) | `sa`, **nur Test-Server** |

Werkzeuge (Docker-Testserver, Regeln, Generator, automatischer Test): [`sql/tools/`](../packages/sync-winworker/sql/tools/README.md).

`VIEW DEFINITION` ist für die Analyse gedacht. Der Start-Check des Sync-Dienstes lässt `VIEW …` zu
([read-only.ts](../packages/sync-winworker/src/source/read-only.ts)).

**Testen vor Ausführung auf dem Live-Server:** Docker Desktop, Container `mcr.microsoft.com/azure-sql-edge`
(volles `mssql/server` braucht 2 GB RAM in der Docker-VM), Testdatenbanken nach WinWorker-Muster, Skript als
Admin und danach als `malerHub-sync` mit Erfolgs- und Fehlerfällen ausführen, auch wiederholt.

## 2. Datenbanken

WinWorker legt **pro Modul eine eigene Datenbank** an, Namensschema `WinWorker_<Modul>_<Mandant>`.
Auf dem Server liegen DBs der WinWorker-Mandanten `Standard`, `Zweitmandant` und `Drittmandant`.

| Modul | Std | Mandant 2 | Mandant 3 | Tabellen (Std) | Inhalt (aus Tabellennamen) |
|---|:-:|:-:|:-:|--:|---|
| Adressen | x | | | 29 | Kunden (alle Adressarten), Ansprechpartner, Lieferanten, Termine, Kundenportal |
| Arbeitspakete | x | x | | 12 | Arbeitspakete (AP) zu Angebots-/Auftragspositionen, Ist-Stand-Meldungen |
| Betriebsdaten | x | x | | 26 | Firmenstamm: Bankkonten, Feiertage, Kostenstellen, Steuersätze, Benutzer/Rechte |
| DBErweiterung | x | x | | 21 | frei definierte Zusatzfelder je Objektart (`<Art>` + `<Art>_Schema`) |
| DatanormOtf | x | | | 11 | Lieferantenkataloge (Datanorm): Preise, Rabatt-/Warengruppen |
| Einstellungen | x | | | 4 | Programmeinstellungen (Key/Value), Profile |
| Mitschreibung | x | x | | 31 | **Zeiterfassung** (Stunden-/Materialmitschreibung), Lohnexport, Arbeitszeitkonten, **Mitarbeiterortungen** |
| MobileLog | x | x | | 4 | Synchronisationen/Aktivitäten der mobilen App |
| Personal | x | x | | 14 | Mitarbeitende (`LohnEmpfaenger`, `GehaltsEmpfaenger`), Mobilgeräte, Lizenzen |
| Positionen | x | x | | 23 | Angebots-/Auftragspositionen (LV), Aufmaß, Bestellpositionen |
| Projekte | x | x | | 103 | Projekte/Baustellen, Belege (Angebot, Rechnung, Mahnung …), Kasse, Fibu, Dokumente, Einteilung |
| Ressourcen | x | x | | 17 | Geräte/Fahrzeuge, Reservierungen, Zählerstände, Wartung |
| Revisionen | | x | x | – | (keine DDL, nicht Standard) |
| SiebertScale | | x | x | – | (keine DDL, nicht Standard) |
| Sperrungen | x | x | x | 2 | technische Datensatzsperren |
| Stammdaten | x | | | 57 | **Material**, Leistungstexte, Lager, Geräte, Sets, Seriennummern |
| Statistik | x | x | | 9 | verdichtete Auswertungen (Projektkosten/-stunden, Personal) |
| Telefonie | x | x | | 7 | Anrufe, Rufnummern |
| Workflow | x | x | | 17 | Aufgaben, Ereignisse, Notizen |

Beobachtungen:

- `Adressen`, `DatanormOtf`, `Einstellungen`, `Stammdaten` gibt es nur als `_Standard`. **Vermutung:** gemeinsame
  DBs aller WinWorker-Mandanten (Zweitmandant hat `Projekte`, aber keine eigene `Adressen`). In `Kunden`,
  `Projekte`, `Material` gibt es **keine Mandanten-Spalte** (belegt). Klären, wie WinWorker die Mandanten dort trennt.
- `Drittmandant` hat nur `Revisionen`, `SiebertScale`, `Sperrungen`: wohl Altbestand oder Testmandant.
- **Sortierungen (Collations):** fast alles `Latin1_General_CI_AS`; einzelne Spalten in Adressen, Arbeitspakete,
  DBErweiterung, Mitschreibung, Workflow mit `SQL_Latin1_General_CP1_CI_AS` (belegt). Abfragen, die Textspalten
  über DB-/Tabellengrenzen vergleichen, verbinden oder per `UNION` zusammenführen, brauchen `COLLATE DATABASE_DEFAULT`
  (sonst Fehler 451, so am 2026-12-16 im Inventar-Skript passiert). Joins über `int`-Schlüssel sind nicht betroffen.

## 3. Allgemeine Muster (belegt)

- **Keine Fremdschlüssel, keine Sichten (bis auf eine), keine Prozeduren** im Export. Beziehungen sind nur
  logisch, über Namenskonventionen. Die Zuordnungen in Abschnitt 4 sind daher Vermutungen und mit Daten zu prüfen.
- **Ungarische Notation:** Präfix = Typ. `s` Text, `l`/`n` Ganzzahl, `b` bit, `dz` Datum/Zeit, `d`/`f` Dezimal,
  `c` Geldbetrag, `g` GUID, `e` Enum (Code), `CRC…` Prüfsumme. Ältere Spalten ohne Präfix (`Aufgenommen`, `Geändert`).
- **Schlüssel:** ältere Tabellen `StammIndex`/`ProjektIndex` (`int`), neuere `gID` (`uniqueidentifier`).
  Verweise: `l<Ding>Index` bzw. `<Ding>Index` (int), `g<Ding>ID` (GUID).
- **Zeitstempel:** `Aufgenommen`/`Geändert` bzw. `dzAufgenommen`/`dzGeaendert` in fast allen Stammtabellen
  → Grundlage für spätere Delta-Syncs.
- **In jeder DB:** `Versionskontrolle` (`Versionsnummer`, `sDBStrukturMD5`, `sDBTyp`, `gDBGuid`) → der Sync kann
  beim Start die Schemaversion prüfen und bei einem WinWorker-Update ohne Prüfung anhalten.
  Außerdem `LogDBAction`, `Sperrungen`, `Zugriff` (technisch, für uns irrelevant).
- **Musterdaten:** `bIstMusterdatensatz` in `Kunden`, `LohnEmpfaenger`, `Material` → beim Import ausfiltern.
- **Suchbaum:** `sSuchbaum1…10` = frei belegbare Kategorien.

## 4. Tabellen pro Entität (Import-Vertrag)

Ziel: die `TODO_…`-Platzhalter in [`queries.ts`](../packages/sync-winworker/src/source/queries.ts) ersetzen.
Felder des Import-Vertrags: [`winworker-import.ts`](../packages/shared/src/winworker-import.ts).

| Entität | DB.Tabelle | Schlüssel | Status |
|---|---|---|---|
| customers | `Adressen.Kunden` | `StammIndex` (int, PK), `gID` (unique) | Kandidat, Feldzuordnung prüfen |
| sites | `Projekte.Projekte` | `ProjektIndex` (int, PK) | Kandidat, Adresse/Aktiv prüfen |
| employees | `Personal.LohnEmpfaenger` | `StammIndex` (int, Identity, PK), `gID` | Kandidat; `GehaltsEmpfaenger` klären |
| materials | `Stammdaten.Material` | `StammIndex` (int, PK) | Kandidat, Artikelnummer unklar |

### customers ← `Adressen.Kunden` (137 Spalten)

`Kunden` enthält **alle Adressarten** (Kunden, Objekte/Baustellenadressen, Planer, Lieferanten …):
Nummernkreise `lKundenNr`, `lObjektNr`, `lPlanerNr`, `lLieferantenNr`; frei definierte Typen `bAdrType01…10`
(Bedeutung in `UserDefinedAdrTypes`).

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `StammIndex` | |
| name | `sFirma` bzw. `sName` + `sVorname` | `AnFirma` (bit) unterscheidet Firma/Person (Vermutung) |
| Filter | nur Kunden, die an übertragenen Projekten hängen (`Projekte.KundenIndex`) | so in queries.ts vorgesehen |
| Filter | `bAnonymisiert = 0`, `bIstMusterdatensatz = 0` | |

Nicht lesen (nicht im Vertrag): Bank (`sIBAN`, `sBIC` …), Kontakt (`sTelefon`, `sMobil`, `sEmail` …),
Geburtstag/Jahrestag, `sMemo`, `sBemerkung`, Geo (`dLocationLongitude/Latitude`).

### sites ← `Projekte.Projekte` (102 Spalten)

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `ProjektIndex` | |
| number | `sProjektNummer` | Alternativ `sAlternativePrjNr`, `sAuftraggeberPrjNr` |
| name | `sBauvorhaben` / `sProjekt` / `sBaustelle` | welches im Büro genutzt wird: mit Daten prüfen |
| street/postalCode/city | über `lObjektIndex` → `Adressen.Kunden` (`sStrasse`, `sPLZ`, `sOrt`) | Vermutung; Alternativ `Projekt Info.sO1…sO7` (Objektadresse als Textzeilen) |
| customerExternalId | `KundenIndex` → `Adressen.Kunden.StammIndex` | Vermutung; `lEndkunde` gibt es zusätzlich |
| active | `bAktiv`, `bArchiv`, `bIstAbgeschlossen`, `bAbgerechnet`, `sPrjStatus` | Kombination mit Daten klären |
| startDate/endDate | `dzStart`, `dzEnde` | daneben `dzWunschStart/-Ende` |

Weitere Verweise: `lMABaustelle`, `lMABetrieb`, `lMASachbearbeiter` → vermutlich `Personal.LohnEmpfaenger.StammIndex`.
`Projekt Info` hat je Projekt Adressblöcke `R` (Rechnung), `O` (Objekt), `P` (Planung), `L` (Leistungsempfänger).
Einteilung von Personen auf Projekte: `Projekte.MitarbeiterEinteilung` (`lProjektindex`, `lMAIndex`).

### employees ← `Personal.LohnEmpfaenger` (70 Spalten)

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `StammIndex` | |
| personnelNumber | `sMANr` | |
| firstName / lastName | `sVorname` / `sName` | |
| active | `Abgang IS NULL OR Abgang > heute` | Vermutung; `Zugang` = Eintritt |
| Filter | `bKalkulatorisch = 0`, `bIstMusterdatensatz = 0` | kalkulatorische MA sind Rechenposten (Vermutung) |

`GehaltsEmpfaenger` (31 Spalten, deutlich weniger Felder) wirkt wie eine ältere/zweite Personengruppe
(Angestellte?). Zeilenzahl prüfen, ob sie genutzt wird.
**Nie lesen:** `GeburtsDatum`, Adresse, Lohn (`cStundenLohn`, `dWochenStd` …), `dLeistungsfaehigkeitvH` und die
Geheimnis-Spalten (Abschnitt 6).

### materials ← `Stammdaten.Material` (145 Spalten)

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `StammIndex` | |
| articleNumber | **unklar** | keine Spalte „Artikelnummer“; Kandidaten `sCalcBestellNr`, `sCalcDNArtikelNr`, `sEAN`, `sBarcode`, `sFremdIndex` |
| name | `sKurztext` | `sKurztext2`, `sLangtext` zusätzlich |
| unit | `sEinheit` | |
| active | `dzAuslaufArtikel IS NULL OR > heute` | Vermutung |
| Filter | `bIstMusterdatensatz = 0` | |

`LMaterial` ist **nicht** der Artikelstamm, sondern Material innerhalb von Leistungen (`LeistungsIndex`, `MaterialIndex`).
`DatanormOtf` enthält Lieferantenkataloge (nicht der eigene Stamm).

## 5. Für spätere Module interessant

| Thema | Tabellen | Hinweis |
|---|---|---|
| Zeiterfassung | `Mitschreibung.Stundenmitschreibung` (87), `StundenmitschreibungUnverarbeitet` (48) | enthält Start-/End-Geokoordinaten |
| Material auf Baustelle | `Mitschreibung.Materialmitschreibung` | |
| Personaleinteilung | `Projekte.MitarbeiterEinteilung`, `RessourcenEinteilung` | |
| Geräte/Fahrzeuge | `Ressourcen.Ressourcen`, `Fahrzeuge`, `Ressourcen_Reservierungen` | |
| Termine | `Adressen.Termine`, `Termine_Mitarbeiter`, `Ressourcen.Termine` | |
| Pläne/Fotos | `Projekte.Plaene`, `Plaene_Markierungen_Medien` | Dateien in AWS S3 (`sAwsKeyName`) |
| Aufgaben | `Workflow.Tasks`, `WorkflowEvents` | |
| Feiertage | `Betriebsdaten.Feiertage`, `Feiertagsgruppen` | |

**Datenschutz:** `Mitschreibung.Mitarbeiterortungen` (Zeitpunkt + Längen-/Breitengrad je Person) und die
Geo-Spalten der Stundenmitschreibung sind Bewegungsdaten. Nach den Projektregeln **nie übernehmen**
(keine Bewegungsprofile).

## 6. Geheimnisse in WinWorker (Sicherheitsbefund)

Mit `db_datareader` darf der Sync-Login **alle** Spalten lesen, auch diese (belegt in der DDL):

| DB.Tabelle | Spalten |
|---|---|
| `Personal.LohnEmpfaenger` | `Passwort`, `sVotingDBPasswordHash`, `sEncryptionKey`, `sCrmPassword` |
| `Personal.MandantenMitarbeiterIDs` | `sAwsAccessKeyID`, `sAwsSecretAccessKey` |
| `Adressen.Kunden_Portalzugang` | `sAwsAccessKeyID`, `sAwsSecretKey` |
| `Adressen.IdsLogins` | `sIdsPasswort` |
| `Einstellungen.Einstellungen` | `sValue` (Key/Value, kann Zugangsdaten enthalten) → ganze Tabelle |

[`readonly-geheimnisse-sperren.sql`](../packages/sync-winworker/sql/readonly-geheimnisse-sperren.sql) verbietet
das per Spalten-`DENY` (Vorrang vor `db_datareader`, getestet). Folge: `SELECT *` auf diese Tabellen schlägt
fehl, ausdrücklich genannte Spalten gehen. Ziel bleibt: für den Produktivbetrieb statt `db_datareader` nur
`GRANT SELECT` auf die wirklich genutzten Tabellen/Spalten.

## 7. Folgen für den Sync-Dienst

- Der Dienst verbindet sich heute mit **einer** DB (`WINWORKER_SQL_*`). Die vier Entitäten liegen in vier DBs
  (Adressen, Projekte, Personal, Stammdaten). Abfragen über DB-Grenzen (`[WinWorker_Projekte_Standard].dbo.…`)
  gehen mit demselben Login; Joins dort über `int`-Schlüssel, Text-Vergleiche mit `COLLATE DATABASE_DEFAULT`.
- Der Start-Check der Rechte prüft nur die verbundene DB. Bei mehreren DBs muss er jede genutzte DB prüfen.
- Der WinWorker-Mandant (Suffix `_Standard`/`_Zweitmandant`) muss konfigurierbar sein (Env), nicht im Code stehen.
- Start-Check gegen `Versionskontrolle` (Versionsnummer/MD5), damit ein WinWorker-Update nicht unbemerkt die
  Abfragen bricht.

## 8. Offene Fragen

- [ ] SQL-Server-Version und Edition (`SELECT @@VERSION`).
- [ ] Welcher WinWorker-Mandant ist produktiv? Wie trennt WinWorker Mandanten in den nur einmal vorhandenen DBs?
- [ ] Kunden: Wie erkennt man echte Kunden gegenüber Objekt-/Planer-/Lieferantenadressen (`lKundenNr > 0`? `bAdrType…`?)
- [ ] Projekte: welches Namensfeld, welche Aktiv-Logik, Baustellenadresse über `lObjektIndex` oder `Projekt Info`?
- [ ] Material: welche Spalte ist die Artikelnummer?
- [ ] Wird `GehaltsEmpfaenger` genutzt? Was bedeutet `bKalkulatorisch`?
- [ ] Mit WinWorker-Support klären: ist ein zusätzlicher Lese-Login unterstützt, wie oft ändert sich das Schema?

## 9. Nächste Schritte

Stand 2026-12-16: echte Backups der 17 `_Standard`-DBs liegen anonymisiert auf dem Docker-Testserver
(`mh-winworker-test`, 127.0.0.1:14340, Abschnitt 10). Die Stand-Skripte sind fertig.

1. Testserver einmal mit `testserver.ps1 -Recreate` neu anlegen (bringt `/stand`), dann
   `testserver-stand-sichern.sql` mit `@bezeichnung = N'anonymisiert'`.
2. Auf dem Testserver `readonly-alle-dbs.sql` für einen Lese-Login. Entwicklung und Claude greifen nur
   damit zu, nie als `sa`. (erledigt 2026-12-16)
   **Lücke:** `Einstellungen.Einstellungen.sValue` (Schlüssel-Wert-Einstellungen, kann Zugangsdaten enthalten)
   wird von der Anonymisierung nicht verändert. Sofort: `readonly-geheimnisse-sperren.sql` auch auf dem
   Testserver für den Lese-Login ausführen (sperrt u. a. die ganze Tabelle). Dauerhaft: Tabelle in
   `tools/rules.mjs` zu `CLEAR_TABLES` (der Sync braucht sie nicht), neu erzeugen, testen, auf der Testkopie
   erneut anonymisieren, Stand neu sichern. Danach Regelliste auf weitere Schlüssel-Wert-Tabellen prüfen.
3. `readonly-geheimnisse-sperren.sql` auf dem Live-Server als Admin ausführen (erst `@apply = 0`, dann `1`).
4. Gegen die anonymisierte Testkopie die offenen Fragen (Abschnitt 8) klären: Zeilenzahlen, Füllgrad, Codewerte
   (`sPrjStatus`, `bAktiv`/`bArchiv`, `lKundenNr > 0` …), Artikelnummer bei Material.
5. Feldzuordnung in `queries.ts` eintragen und gegen die Testkopie prüfen.

## 10. Anonymisierte Testkopie

Ziel: gegen echte Strukturen und Mengen entwickeln, ohne echte Personendaten. Ablauf (Details in
[`sql/tools/README.md`](../packages/sync-winworker/sql/tools/README.md)):

1. Docker-Testserver `winworker-test` mit `tools/testserver.ps1` (Azure SQL Edge, 127.0.0.1:14340; volles SQL Server
   braucht ≥ 2 GB RAM in der Docker-VM, hier begrenzt). Backups von SQL Server 2019 (Version 15) lassen sich einspielen.
2. `*.dat` (WinWorker-Datensicherung `WWSQLBackup_<Zeit>_<Nr>_<DB>.dat`) in `%USERPROFILE%\malerhub-winworker-test\backup`.
3. [`testserver-backups-einspielen.sql`](../packages/sync-winworker/sql/testserver-backups-einspielen.sql), danach sofort
   [`anonymisieren-testkopie.sql`](../packages/sync-winworker/sql/anonymisieren-testkopie.sql) und dessen Prüfteil.
4. Stand sichern: [`testserver-stand-sichern.sql`](../packages/sync-winworker/sql/testserver-stand-sichern.sql)
   (`@bezeichnung = N'anonymisiert'`). Zurück auf diesen Stand jederzeit mit
   [`testserver-stand-zuruecksetzen.sql`](../packages/sync-winworker/sql/testserver-stand-zuruecksetzen.sql)
   (`@stand` leer = neuester). So muss kein echtes Backup erneut eingespielt und anonymisiert werden.
5. Erst danach Zugriff für die Entwicklung, mit Lese-Login.

- **Stand (2026-12-16):** Vollsicherung je DB (`COPY_ONLY`, `CHECKSUM`, danach `RESTORE VERIFYONLY`) in
  `%USERPROFILE%\malerhub-winworker-test\stand\<yyyyMMdd-HHmm>_<Bezeichnung>\<DB>.bak`. Zeit in UTC (Container).
  Der Ordner liegt auf dem Host und überlebt `testserver.ps1 -Remove`. Platzbedarf etwa wie die DBs (keine Kompression).
  Bewusst kein Datenbank-Snapshot: der liegt neben den Datendateien im Volume und ist mit ihm weg.
  Zurücksetzen: `REPLACE` je `.bak`, offene Verbindungen werden getrennt, DBs ohne Sicherung im Stand bleiben und
  werden gemeldet. Jeder Fehler bricht das Skript ab (`XACT_ABORT`). Getestet im Wegwerf-Container: Schutzabbrüche,
  Probelauf ändert nichts, Daten/Tabellen/gelöschte DB zurück, offene Verbindung, Wiederherstellungsmodell bleibt,
  unbekannter Stand, kaputte `.bak`. Vorhandene Container einmal mit `testserver.ps1 -Recreate` neu anlegen, damit
  `/stand` eingehängt ist (DBs liegen im Volume und bleiben).

- **Verfahren (Entscheidung 2026-12-16):** nur bekannte Personenspalten, per fester Regelliste
  (669 Spalten in 194 Tabellen, aus den DDL-Exporten erzeugt). Namen, Adressen, Windows-Benutzer, Rechner,
  Dateinamen werden zu Pseudonymen (`Name-…`, `Adr-…`, `User-…`; gleicher Wert → gleiches Pseudonym über alle DBs,
  zufälliges Salz pro Lauf). PLZ/Telefon/Mail werden zu Ersatzwerten. Freitexte (Memo, Bemerkung, Notiz, Hinweis,
  Log-Infos, Verwendungszweck …) werden zu „anonymisiert“. Bank, Steuer-IDs, Geheimnisse, Geburtsdatum, Geodaten,
  Stundenlohn und Adress-XML werden zu NULL. `Mitarbeiterortungen` wird geleert.
- **Bleibt lesbar:** Schlüssel, Beträge, Mengen, Datumswerte, Katalog-, Leistungs- und Positionstexte,
  Projekt- und Materialnummern. Restrisiko: Positionstexte (LV) können Ortsangaben enthalten.
- **Schutz:** läuft nur, wenn `@testServer` = `@@SERVERNAME`, kein WinWorker-Programm verbunden ist und
  `@bestaetigung` gesetzt ist. Spalten, die es in der Version nicht gibt, werden übersprungen und gemeldet.
- **Getestet (2026-12-16):** im Container alle 17 DBs aus den DDL-Exporten nachgebaut (413 Tabellen), erfundene
  Personendaten in alle 194 Tabellen. Vorher Marker in 636 Spalten, nachher in keiner Textspalte aller DBs.
  Schutzabbrüche, Trockenlauf (ändert nichts), Wiederholung, eindeutige Indizes und NOT-NULL-Spalten geprüft.
- **Danach:** Kopie nicht weitergeben, kein Backup der anonymisierten DB verteilen (gelöschte Inhalte können in
  Datendateien/Log liegen bleiben). Zugriff für MalerHub-Entwicklung nur per SQL mit Lese-Login.
- Bei neuen WinWorker-Versionen: DDL neu exportieren und Regelliste prüfen (neue Spalten sind sonst nicht abgedeckt).
