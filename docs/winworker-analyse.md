# WinWorker: Analyse der SQL-Server-Datenbanken

Arbeitsdokument für den Sync-Dienst (`packages/sync-winworker`). Hier landet alles, was wir über die
WinWorker-Datenbanken herausfinden, damit spätere Arbeit nicht bei null anfängt. Entscheidungen
gehören weiterhin in ADRs ([0010](adr/0010-winworker-readonly.md), [0013](adr/0013-winworker-sync-vertrag.md),
[0024](adr/0024-stammdaten-uebernahme.md)); dieses Dokument sammelt Fakten und Befunde.

**Regeln für dieses Dokument:** nur Struktur (Datenbanken, Tabellen, Spalten, Schlüssel, Zeilenzahlen,
Wertebereiche wie Statuscodes). **Keine Inhalte**: keine Namen, Adressen, Telefonnummern, Beispielzeilen
aus echten Daten. WinWorker wird nur gelesen, nie beschrieben.

**Kennzeichnung:** „belegt“ = auf dem Server bzw. mit Daten geprüft. „Vermutung“ = aus Namen abgeleitet, mit Daten prüfen.

Stand: 2026-12-16. **Quelle ist die anonymisierte Testkopie** (Backup vom 2026-12-15, nur Aggregate über den
Lese-Login). Der anfangs genutzte DDL-Export (DBeaver) gilt nicht mehr als Quelle (Tabellen und Spalten stimmten
mit dem Server überein, Prozeduren fehlten). Tabellen, Schlüssel und Verknüpfungen: [winworker-datenmodell.md](winworker-datenmodell.md).

## 1. Zugang

| Was | Wert |
|---|---|
| Server | SQL Server 2019, Build 15.0.4520 (aus den Backups; Edition noch offen) |
| WinWorker-DB-Version | `Versionskontrolle.Versionsnummer` = 243 (Projekte) |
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

Umgezogen nach [winworker-datenmodell.md](winworker-datenmodell.md) (Datenbanken, Inhalt, Tabellen,
Zeilenzahlen). Dort wird es gepflegt.

## 3. Allgemeine Muster

Umgezogen nach [winworker-datenmodell.md](winworker-datenmodell.md) (Muster, Eigenheiten, geprüfte Beziehungen).

## 4. Tabellen pro Entität (Import-Vertrag)

Umgesetzt in [`queries.ts`](../packages/sync-winworker/src/source/queries.ts) (`buildWinworkerQueries(mandant)`),
Felder des Import-Vertrags: [`winworker-import.ts`](../packages/shared/src/winworker-import.ts).
Probelauf gegen die Testkopie (2026-12-16, `--dry-run`, Lese-Login): 47 Kunden, 91 Baustellen, 27 Mitarbeitende
(1 verworfen, ohne Vorname). Material seit 2026-12-17 eingegrenzt: 187 Artikel (6 verworfen, ohne Artikelnummer),
vorher der ganze Stamm mit 182.952.

**Allgemein (Testkopie):** WinWorker speichert „kein Datum“ als `1800-01-01` (belegt in `dzStart`, `dzEnde`,
`Abgang`, `dzLetzterLeistungsstand`). `bit`-Spalten sind oft `NULL` (→ `ISNULL(…, 0)`).

| Entität | DB.Tabelle | Schlüssel | Status |
|---|---|---|---|
| customers | `Adressen.Kunden` | `StammIndex` (int, PK), `gID` (unique) | umgesetzt |
| sites | `Projekte.Projekte` | `ProjektIndex` (int, PK) | umgesetzt; Adresse siehe unten |
| employees | `Personal.LohnEmpfaenger` | `StammIndex` (int, Identity, PK), `gID` | umgesetzt |
| materials | `Stammdaten.Material` | `StammIndex` (int, PK) | umgesetzt; nur genutzte Artikel (siehe unten) |

### customers ← `Adressen.Kunden` (137 Spalten)

`Kunden` ist als Sammeltabelle für alle Adressarten angelegt (`lKundenNr`, `lObjektNr`, `lPlanerNr`,
`lLieferantenNr`, `bAdrType01…10`, Bedeutung in `UserDefinedAdrTypes`). **Testkopie:** 2307 Adressen, davon
2295 mit `lKundenNr > 0`, 1 Lieferant, **keine** Objekt- oder Planeradressen (`lObjektNr`/`lPlanerNr` immer 0).
`bAdrType01` bei 2262 gesetzt. Kein Musterdatensatz, nichts in WinWorker anonymisiert. 1378 Adressen hängen an
Projekten, 47 an aktiven Baustellen. `AnFirma` ist uneinheitlich: 147 Firmen, aber 417 weitere Adressen mit
`AnFirma = 0` haben `sFirma` gefüllt (davon 171 ohne `sName`).

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `StammIndex` | |
| name | `AnFirma = 1` → `sFirma`; sonst `sName, sVorname`; ohne `sName` → `sFirma` | |
| Filter | nur Kunden an übertragenen Baustellen (`Projekte.KundenIndex`) | |
| Filter | `bAnonymisiert = 0`, `bIstMusterdatensatz = 0` | |

Nicht lesen (nicht im Vertrag): Bank (`sIBAN`, `sBIC` …), Kontakt (`sTelefon`, `sMobil`, `sEmail` …),
Geburtstag/Jahrestag, `sMemo`, `sBemerkung`, Geo (`dLocationLongitude/Latitude`).

### sites ← `Projekte.Projekte` (102 Spalten)

**Testkopie:** 4589 Projekte. `sProjektNummer` immer gefüllt und eindeutig: 7 Ziffern, bei 18 internen Projekten
(`bUnproduktiv = 1`) 3 Ziffern. `sProjekt` immer gefüllt, `sBauvorhaben` (5) und `sBaustelle` (8) fast nie.
`bAktiv = 1` bei 94 (davon 3 unproduktiv); `bArchiv` (8) und `bIstAbgeschlossen` (6) nie zusammen mit `bAktiv`.
`bAbgerechnet` (2301) auch bei aktiven Projekten. `sPrjStatus` fast nie gefüllt (`Ausführung`, `Erledigt`,
`Entwurf`; nie bei aktiven). `dzStart`/`dzEnde` praktisch ungenutzt (14 bzw. 10 echte Werte, sonst 1800-01-01),
`dzMobileDataChanged` ist aktuell (bis 2026-12-15).

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `ProjektIndex` | |
| number | `sProjektNummer` | |
| name | `sProjekt` (sonst `sBauvorhaben`, `sBaustelle`), auf 200 Zeichen gekürzt | |
| street/postalCode/city | `lObjektIndex` → `Adressen.Kunden` (`sStrasse`, `sPLZ`, `sOrt`) | nur 5 Projekte haben eine Objektadresse, sonst leer |
| customerExternalId | `KundenIndex` → `Adressen.Kunden.StammIndex` | nur wenn die Adresse existiert und kein Muster ist (7 Verweise ins Leere) |
| active | `bAktiv` | |
| Filter | `bAktiv = 1`, nicht `bArchiv`, nicht `bIstAbgeschlossen`, nicht `bUnproduktiv` | |
| startDate/endDate | `dzStart`, `dzEnde` | 1800-01-01 → leer |

**Baustellenadresse:** `Projekt Info` (Blöcke `R` Rechnung, `O` Objekt, `P` Planung, `L` Leistungsempfänger)
hilft nicht: `lRAdr` = `KundenIndex` (Rechnungsadresse = Kunde), die Objektzeilen `sO1…sO7` sind fast leer
(`sO5` bei 4486 gefüllt, aber nur 2 verschiedene Werte, also Vorbelegung), `lOAdr` 5-mal. Die Kundenadresse
wird bewusst **nicht** als Baustellenadresse übernommen (bei Hausverwaltungen falsch). Ob die Baustellenadresse
im Projektnamen steht (die Anonymisierung behandelt `sProjekt` als Adresse), im Büro klären (Abschnitt 8).

Weitere Verweise: `lMABaustelle` (1-mal gesetzt), `lMASachbearbeiter` → `Personal.LohnEmpfaenger.StammIndex`
(belegt, keine Verweise ins Leere). `KundenIndex` = `lEndkunde` bei 4568 von 4589.
`Projekte.MitarbeiterEinteilung` ist leer (Einteilung wird nicht genutzt).

### employees ← `Personal.LohnEmpfaenger` (70 Spalten)

**Testkopie:** 83 Personen, 51 ausgeschieden (`Abgang` in der Vergangenheit), 32 ohne Abgang (leer oder
1800-01-01), davon 4 `bKalkulatorisch` → **28 aktive**, passt zur Betriebsgröße. `sMANr` nur bei 9 der 28 aktiven
gefüllt (1–3 Ziffern), daher im Vertrag optional. 1 aktive Person ohne `sVorname` (wird verworfen).
`GehaltsEmpfaenger` ist **leer** (0 Zeilen) und wird nicht gelesen.

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `StammIndex` | |
| personnelNumber | `sMANr` | oft leer |
| firstName / lastName | `sVorname` / `sName` | |
| active | immer 1 (nur aktive werden gelesen) | |
| Filter | `Abgang` leer, 1800-01-01 oder ab heute; `bKalkulatorisch = 0`, `bIstMusterdatensatz = 0` | |

**Nie lesen:** `GeburtsDatum`, Adresse, Lohn (`cStundenLohn`, `dWochenStd` …), `dLeistungsfaehigkeitvH` und die
Geheimnis-Spalten (Abschnitt 6).

### materials ← `Stammdaten.Material` (145 Spalten)

**Testkopie:** 182.993 Artikel, fast alle aus Datanorm-Katalogen (`sCalcDNMatchCode` bei 164.535, nur 661
verschiedene). `sCalcDNArtikelNr` ist überall, wo beide gefüllt sind, gleich `sCalcBestellNr` (179.841) und
**nicht eindeutig** (100.693 verschiedene; gleiche Nummer bei mehreren Lieferanten). `sFremdIndex` fast immer
gefüllt, gleiches Muster. `sEAN`/`sBarcode` bei etwa zwei Dritteln. 88 Auslaufartikel, keine Musterdaten.
70 verschiedene Einheiten (`ST`, `QM`, `l`, `Stück`, `kg` …, uneinheitlich). `Mitschreibung.Materialmitschreibung`
hat nur 679 Zeilen (2015–2023) und taugt nicht als Filter „genutzte Artikel“.

| Vertrag | Spalte | Anmerkung |
|---|---|---|
| externalId | `StammIndex` | |
| articleNumber | `sCalcDNArtikelNr`, sonst `sFremdIndex` | ohne beides wird die Zeile verworfen |
| name | `sKurztext` (max. 40 Zeichen) | `sKurztext2`, `sLangtext` zusätzlich |
| unit | `sEinheit` | |
| active | `dzAuslaufArtikel` nicht erreicht | |
| Filter | `bIstMusterdatensatz = 0` | |
| Filter | nur Artikel aus `Positionen.AngPos_Material` (siehe unten) | `StammIndex = 0` dort = freier Text |

**Eingrenzung (Entscheidung 2026-12-17):** Übertragen wird nicht der ganze Stamm, sondern die Vereinigung aus
(a) Artikeln in Materialpositionen laufender Baustellen (147) und (b) gängigen Artikeln: in mindestens 2 Projekten,
die laufen oder deren `dzMobileDataChanged` bzw. `dzAbgerechnet` höchstens 2 Jahre zurückliegt (165). Zusammen
193 Artikel. Last pro Lauf: 1 Block, ca. 22 KB, ca. 80 ms Abfrage (voller Stamm: 366 Blöcke, ca. 21 MB, mindestens
6 Minuten bei 60 Anfragen pro Minute). Material aus Leistungen (`LMaterial`, 74 Artikel) bewusst nicht. Liest
zusätzlich die DB `Positionen`.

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

Mit `db_datareader` darf der Sync-Login **alle** Spalten lesen, auch diese (Spalten auf dem Server vorhanden):

| DB.Tabelle | Spalten |
|---|---|
| `Personal.LohnEmpfaenger` | `Passwort`, `sVotingDBPasswordHash`, `sEncryptionKey`, `sCrmPassword` |
| `Personal.MandantenMitarbeiterIDs` | `sAwsAccessKeyID`, `sAwsSecretAccessKey` |
| `Adressen.Kunden_Portalzugang` | `sAwsAccessKeyID`, `sAwsSecretKey` |
| `Adressen.IdsLogins` | `sIdsPasswort` |
| `Sperrungen.Sperrungen` | `sToken` (ergänzt 2026-12-17, in der Testkopie leer) |
| `Einstellungen.Einstellungen` | `sValue` (Key/Value, kann Zugangsdaten enthalten) → ganze Tabelle |

[`readonly-geheimnisse-sperren.sql`](../packages/sync-winworker/sql/readonly-geheimnisse-sperren.sql) verbietet
das per Spalten-`DENY` (Vorrang vor `db_datareader`, getestet). Folge: `SELECT *` auf diese Tabellen schlägt
fehl, ausdrücklich genannte Spalten gehen. Die Liste muss zu den Geheimnissen in `tools/rules.mjs` passen
(Test `src/geheimnisse.test.ts`). Suche nach Spaltennamen mit Passwort, Token, Secret, Key, Hash in allen DBs
der Testkopie (2026-12-17): sonst nur Schlüssel-IDs, Dateinamen und ein öffentlicher Schlüssel lesbar.

**Offen (Sicherheitsbefund):** `readonly-alle-dbs.sql` gibt `db_datareader` in **allen** DBs des Mandanten (für
Analyse und `datenmodell.mjs`). Der Sync braucht nur Adressen, Projekte, Personal, Positionen, Stammdaten und dort
nur wenige Tabellen. Für den Produktivbetrieb: Lese-Login nur mit `GRANT SELECT` auf die genutzten Tabellen bzw.
Spalten, Analyse mit einem eigenen, befristeten Login.

## 7. Folgen für den Sync-Dienst

- **Erledigt (2026-12-16):** Der Dienst verbindet sich mit einer DB (`WINWORKER_SQL_DATABASE`, z. B.
  `WinWorker_Projekte_Standard`) und liest die vier Entitäten über dreiteilige Namen aus Adressen, Projekte,
  Personal, Positionen (seit 2026-12-17, für die Material-Eingrenzung) und Stammdaten. Joins nur über `int`-Schlüssel (keine Text-Vergleiche, daher kein `COLLATE` nötig).
- **Erledigt:** Der WinWorker-Mandant kommt aus `WINWORKER_SQL_DATABASE` (Muster `WinWorker_<Modul>_<Mandant>`,
  sonst startet der Dienst nicht), keine neue Env-Variable.
- **Erledigt:** Der Start-Check der Rechte (`fn_my_permissions`, `HAS_PERMS_BY_NAME`) läuft für die verbundene DB
  und jede genutzte DB (dreiteilige Namen, gegen den Testserver geprüft: Lese-Login 0 schreibbare Objekte, `sa` 140).
- Offen: Start-Check gegen `Versionskontrolle` (Versionsnummer/MD5), damit ein WinWorker-Update nicht unbemerkt die
  Abfragen bricht. Vorher klären, wer bei einem Update die Abfragen prüft (der Dienst würde dann anhalten).

## 8. Offene Fragen

- [x] SQL-Server-Version: 2019, Build 15.0.4520 (Restore-Historie). Edition offen (`SELECT @@VERSION` im Büro).
- [ ] Welcher WinWorker-Mandant ist produktiv? `_Standard` enthält aktuelle Daten (Projekte bis 2026-12-15).
  Wie trennt WinWorker Mandanten in den nur einmal vorhandenen DBs? In `Betriebsdaten`/`Personal` gibt es nur
  `MandantenMitarbeiterIDs` und `MobileUnit_Mandantenzuordnung`, keine Mandantenspalte in `Kunden`/`Material`.
- [x] Kunden: In `_Standard` gibt es praktisch nur Kunden (`lKundenNr > 0`), keine Objekt-/Planeradressen.
  Gelesen werden ohnehin nur Adressen, die als `KundenIndex` an aktiven Baustellen hängen.
- [x] Projekte: Name `sProjekt`, aktiv = `bAktiv` ohne Archiv/Abgeschlossen/Unproduktiv (Abschnitt 4).
- [ ] **Baustellenadresse:** fast nie als Objektadresse gepflegt. Im Büro fragen: Steht sie im Projektnamen? Soll
  ersatzweise die Kundenadresse gelten (falsch bei Hausverwaltungen)?
- [x] Material: Artikelnummer = `sCalcDNArtikelNr` (= Bestellnummer), sonst `sFremdIndex`; nicht eindeutig.
- [x] **Material-Menge:** statt 183.000 Artikeln nur die von laufenden Baustellen plus gängige (193, Abschnitt 4).
  Ob die Baustelle weitere Artikel braucht, zeigt sich, wenn die App Material nutzt.
- [x] `GehaltsEmpfaenger` ist leer. `bKalkulatorisch`: 4 Einträge ohne Abgang, werden ausgefiltert.
- [ ] Mit WinWorker-Support klären: ist ein zusätzlicher Lese-Login unterstützt, wie oft ändert sich das Schema?
- [ ] **Weiterer WinWorker-Mandant** (Name frei, z. B. `Zweitmandant`): Adressen, Stammdaten usw. gibt es nur als
  `_Standard`. Liest der Mandant seine Kunden/Artikel von dort, und wie unterscheidet WinWorker sie? Bis zur Klärung
  bricht der Sync mit der Liste der fehlenden DBs ab. Dafür bräuchten wir ein Backup eines zweiten Mandanten.
- [ ] Anonymisierungs-Regeln aus dem Schema der Testkopie statt aus dem DDL-Export erzeugen (heute identisch,
  aber bei einer neuen WinWorker-Version sonst zwei Quellen).

## 9. Nächste Schritte

Stand 2026-12-16: echte Backups der 17 `_Standard`-DBs liegen anonymisiert auf dem Docker-Testserver
(`mh-winworker-test`, 127.0.0.1:14340, Abschnitt 10). Die Stand-Skripte sind fertig.

1. ~~Testserver mit `/stand`, Stand sichern~~ (erledigt 2026-12-16: `/stand` war schon eingehängt, Prüfteil der
   Anonymisierung ergab überall 0, Stand `20261216-2242_anonymisiert`, 17 DBs).
2. ~~Lese-Login auf dem Testserver~~ (erledigt 2026-12-16): `malerHub-sync` mit `readonly-alle-dbs.sql` und
   `readonly-geheimnisse-sperren.sql`. Passwort in `%USERPROFILE%\malerhub-winworker-test\sync-passwort.txt`.
   Geprüft: nur `CONNECT`/`SELECT`/`VIEW …`, `UPDATE` (229), `CREATE TABLE` (262), Geheimnis-Spalte (230) und
   `Einstellungen` (229) verweigert. Entwicklung und Claude greifen nur damit zu, nie als `sa`.
   **Lücke (noch offen):** `Einstellungen.Einstellungen.sValue` (Schlüssel-Wert-Einstellungen, kann Zugangsdaten
   enthalten) wird von der Anonymisierung nicht verändert. Für den Lese-Login ist die Tabelle gesperrt (siehe oben).
   Dauerhaft: Tabelle in `tools/rules.mjs` zu `CLEAR_TABLES` (der Sync braucht sie nicht), neu erzeugen, testen,
   auf der Testkopie erneut anonymisieren, Stand neu sichern. Danach Regelliste auf weitere Schlüssel-Wert-Tabellen prüfen.
3. `readonly-geheimnisse-sperren.sql` auf dem Live-Server als Admin ausführen (erst `@apply = 0`, dann `1`).
   **Offen**, nur im Büro möglich.
4. ~~Offene Fragen gegen die Testkopie~~ (erledigt 2026-12-16, Ergebnisse in Abschnitt 4 und 8).
5. ~~Feldzuordnung in `queries.ts`~~ (erledigt 2026-12-16, Probelauf in Abschnitt 4).

Danach:

6. Offene Fragen aus Abschnitt 8 im Büro klären (Baustellenadresse, produktiver Mandant).
7. Probelauf im Büro gegen die Live-DB (`--dry-run`, Lese-Login, `WINWORKER_SQL_DATABASE=WinWorker_Projekte_<Mandant>`).
8. Start-Check gegen `Versionskontrolle` (Abschnitt 7).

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
  Der Stand `20261216-2242_anonymisiert` entstand **vor** dem Lese-Login: nach dem Zurücksetzen fehlen die
  DB-Benutzer, dann `readonly-alle-dbs.sql` und `readonly-geheimnisse-sperren.sql` erneut ausführen (der Login
  in `master` bleibt).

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
  Abgleich 2026-12-17: Die Regeln aus dem DDL-Export und aus dem Server-Schema sind identisch (669 Spalten), es
  fehlt keine Personenspalte. **Offen:** Die Regelliste wird noch aus dem DDL-Export erzeugt (`build-anonymize.mjs`).
  Besser wäre das Schema der eingespielten DBs selbst (keine Extra-Datei). Umbau steht aus (Abschnitt 8).
