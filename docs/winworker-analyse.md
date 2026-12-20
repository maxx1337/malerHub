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
Einteilung: gepflegt wird `Projekte.RessourcenEinteilung` (Plantafel), nicht `MitarbeiterEinteilung`
(1.780 Zeilen, aber nur eine Sammelbuchung vom 2026-12-03 mit `lMAIndex = 0`; früher hier als „leer“ notiert,
siehe Abschnitt 4a).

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

## 4a. Einteilung, Ansprechpartner, Leistungen, Material (Vertrag v1.1)

Analyse am Testserver 2026-12-20 (nur Lese-Login, nur Strukturen und Aggregate; Inhalte nicht dokumentiert).
Ergebnis: Einteilung, Ansprechpartner, Leistungen und Material sind eindeutig bestimmbar, aber nur für den
Teil der Baustellen, bei dem WinWorker die Daten führt (Zahlen unten). Nichts wird geraten.

### assignments ← `Projekte.RessourcenEinteilung` (belegt)

| Befund | Wert |
|---|---|
| Plantafel | `RessourcenEinteilung` (5.956 Zeilen, `cItemId` eindeutig). Einträge bis 2026-12-18, davon 5.955 mit `eRessourcenTyp = 1` (Person), 1 ohne Typ. Geräte (`gGeraetID`) kommen nicht vor. |
| `MitarbeiterEinteilung` | 1.780 Zeilen, alle am 2026-12-03 in einem Vorgang geschrieben, `lMAIndex = 0` bei allen, 89 Projekte. Ungenutzt, wird nicht gelesen. Die Notiz „leer“ stimmte nicht. |
| Wer / wo | `lMitarbeiterIndex` → `Personal.LohnEmpfaenger.StammIndex` (2 von 5.956 ohne Ziel), `lProjektIndex` → `Projekte.ProjektIndex` (134 ohne Ziel). Keine Einträge ohne Projekt. |
| Wann | **Maßgeblich sind `dzRealerStartTermin` und `dzRealerEndTermin`**: immer derselbe Tag (Differenz 0 bei allen Zeilen), mit realen Arbeitszeiten (z. B. 07:00 bis 15:30). `dzItemStart`/`dzItemEnde` sind Darstellungswerte der Plantafel (Start 00:00, Ende 01:30 am Folgetag) und weichen bei 4.440 Zeilen vom realen Ende ab. |
| Ganztägig/halbtags | Nur über die Uhrzeit der realen Termine ableitbar (z. B. 07:00 bis 13:00). Nicht im Vertrag, Datum genügt. |
| Eindeutigkeit | `cItemId` (int) ist eindeutig, `gID` nicht (5.955 von 5.956). Pro Person und Tag praktisch ein Eintrag (2 Doppelte seit November). |
| Datenstand | 5 bis 18 Einträge je Werktag bis 2026-12-09, danach 1 je Tag; für **heute (2026-12-20) und später gibt es keine Einträge**. Im Zeitfenster heute −7 bis +28 Tage, nur laufende Baustellen, nur aktive Personen: **5 Einträge, 1 Person, 1 Baustelle**. Im Zeitraum der letzten 35 Tage: 219 Einträge, 19 Personen, 19 Baustellen. |
| Fazit | Die Plantafel wird gepflegt, aber kurzfristig (nur wenige Tage im Voraus). Die App zeigt nur, was WinWorker liefert; ein leerer Zukunftsplan ist normal. |

Vertrag: `externalId` = `cItemId`, `siteExternalId` = `lProjektIndex`, `employeeExternalId` = `lMitarbeiterIndex`,
`startDate`/`endDate` = Datum der realen Termine. Fenster heute −7 bis heute +28 Tage, nur Personen, nur laufende
Baustellen, nur aktive Mitarbeitende (wie `employees`).

### siteContacts ← `Adressen.Ansprechpartner` über `Projekte.lKundeASP` (belegt)

- `Projekte` hat vier Verweise: `lKundeASP`, `lObjektASP`, `lPlanungASP`, `lLeistungsempfaengerASP`, dazu den Freitext
  `sObjAnsprechpartner`. Bei den 91 laufenden Baustellen ist **nur `lKundeASP` gepflegt (7 Baustellen)**; die anderen
  Verweise und der Freitext sind leer. Insgesamt 377 von 4.589 Projekten.
- Der Ansprechpartner gehört in allen 7 Fällen zur Kundenadresse (`lAdrIndex = KundenIndex`), 4 verschiedene
  Ansprechpartner (einer an bis zu 3 Baustellen).
- Spalten: `sVorname`, `sName`, Telefon `sMobil` (2 von 7), sonst `sTelefon` (7 von 7). `sPTelefon` leer, wird nicht
  gelesen. Alle Telefonwerte bestehen nur aus Ziffern und `+ / ( ) -` und Leerzeichen. **Nicht gelesen:** E-Mail,
  Fax, Adresse, Funktion, Memo.
- Vertrag: `externalId` = `ProjektIndex` + `:` + `StammIndex` des Ansprechpartners, Name = „Vorname Name“, Telefon =
  Mobil, sonst Festnetz, sonst leer. Nur laufende Baustellen.
- Fazit: Das Feld wird selten gepflegt. Ohne Ansprechpartner zeigt die App nichts an (keine Kunden-Telefonnummer ersatzweise).

### siteItems ← `Positionen.AngPos` (belegt, mit Einschränkung)

- Belegarten (`Buchart`, über die Beleg-Tabellen zugeordnet): 0 Kalkulation, 2 Angebot, 3 Auftragsbestätigung,
  4 Blankett, 5 Lieferschein, 6 Abschlagsrechnung, 7 Rechnung, 8 Gutschrift, 13 Mahnung, 14 Aufmaß, 15 Nachtragsangebot,
  16 Bestellung, 17 Auftragssteuerung, 19 Stornorechnung. Positionen hängen über `gBuchID` = `Projekte.Bücher.gID` am Beleg
  (lückenlos); `uUniquePosId` allein ist je Beleg nicht eindeutig, eindeutig ist `lCounter`.
- **Maßgeblicher Beleg einer laufenden Baustelle:** das erteilte Hauptangebot (`Bücher.Buchart = 2`, nicht storniert,
  `Angebot.AuftragErteilt = 1`, `bIstNachtrag = 0`). Es gibt höchstens eines je Projekt, und es existiert genau dann,
  wenn `Projekte.AuftragErteilt = 1` (34 von 34, geprüft). Auftragsbestätigungen (Art 3) gibt es nur bei 3 laufenden
  Baustellen, 35 von 37 haben zusätzlich das erteilte Angebot: der Inhalt wäre doppelt, die AB wird **nicht** gelesen.
- **Einschränkung:** nur **34 von 91** laufenden Baustellen haben einen erteilten Auftrag. 43 haben nur offene
  Angebote, 14 gar keinen Beleg (46 haben trotzdem Rechnungen). Für diese 57 gibt es keine eindeutige Leistung; sie
  werden nicht geraten (kein „neuestes Angebot“) und bleiben leer.
- **Nachträge:** erteilte Angebote mit `bIstNachtrag = 1` (bei 8 bis 9 laufenden Baustellen) und Nachtragsangebote
  (Art 15, 24 Belege) sind kein eindeutiger Zusatz zum Hauptauftrag (Platzhalter, keine Erteilungskennung bei Art 15).
  **Nicht übernommen**, im Büro klären, ob Nachträge auf der Baustelle sichtbar sein sollen.
- Zeilen in `AngPos` (Beleg des Hauptangebots, laufende Baustellen): `ClassType 0` = Titel (`sPosition` „Titel 01“,
  `sTitelTxt1` = Titelname), `ClassType 1` = Position (`sPosition` = Ordnungszahl, `sKurztext`, `dBelegMasse` = Menge,
  `sEinheit`, `sTitelTxt1` = Titel der Gliederung), `ClassType 4` = reine Textzeile, `ClassType 2` = unklar (24 Zeilen).
  Unterpositionen heißen z. B. `01.2U1`. Gelesen werden nur `ClassType 1` ohne `bAlternativ` und ohne `bBeiBedarf`.
  Reihenfolge = `lCounter`. **Preise (EP, GP, Zuschläge, Kosten) werden nie gelesen.** Langtext (`AngPos_Text`) ist nicht
  im Vertrag (Datensparsamkeit, oft sehr lang); Kurztext genügt für die Baustelle.
- Größe: etwa 900 Positionen für 34 Baustellen.

### siteMaterials ← `Positionen.AngPos_Material` (belegt)

- Gleicher Beleg wie bei den Leistungen (`gBuchID`). 798 Materialzeilen in den Hauptangeboten laufender Baustellen,
  davon 287 mit Artikel (`StammIndex`, alle auflösbar in `Stammdaten.Material`) und 556 mit Text; `dPlanMenge` =
  Positionsmenge × `fPlanVerbrauchProEinheit` (798 von 798 stimmen), Einheit `sEinheit`.
- Dasselbe Material kommt in mehreren Positionen vor. Im Vertrag wird je Baustelle nach Artikel (bzw. Text) und
  Einheit **aufsummiert** (Einkaufsliste). Nicht gelesen: Preise (`dEK`, `dVK`, `cLieferEK` …), Lieferant, Hersteller,
  Gewicht, Fläche. Materialzeilen zu Alternativ-/Bedarfspositionen werden ausgelassen.
- Gilt wie die Leistungen nur für die 34 Baustellen mit erteiltem Auftrag.

### Probelauf (2026-12-20, `--dry-run`, Lese-Login, Testkopie)

| Entität | Zeilen | Baustellen | Dauer ca. |
|---|---|---|---|
| assignments | 5 (0 verworfen) | 1 | < 1 s |
| siteContacts | 7 (0 verworfen) | 7 | < 1 s |
| siteItems | 853 (0 verworfen) | 34 | 9 s |
| siteMaterials | 382 (0 verworfen), aufsummiert aus 798 Zeilen | 34 | 4 s |

Die Abfragen lesen keine Preise und keine Spalten außerhalb des Vertrags. Der Lese-Login (`db_datareader` auf allen
DBs) reicht, eine zusätzliche Freigabe ist nicht nötig; `Positionen` und `Personal` werden vom Start-Check schon geprüft.

### Offen

- [ ] Nachträge auf der Baustelle zeigen? (Büro fragen)
- [ ] Baustellen ohne erteilten Auftrag (43 mit offenem Angebot): Soll das Büro den Auftrag in WinWorker erteilen,
  oder wird später ein manueller Bezug möglich?
- [ ] Ansprechpartner: nur `lKundeASP` gepflegt. Wird `lObjektASP` im Betrieb später genutzt, hier ergänzen.

## 5. Für spätere Module interessant

| Thema | Tabellen | Hinweis |
|---|---|---|
| Zeiterfassung | `Mitschreibung.Stundenmitschreibung` (87), `StundenmitschreibungUnverarbeitet` (48) | enthält Start-/End-Geokoordinaten |
| Material auf Baustelle | `Mitschreibung.Materialmitschreibung` | |
| Personaleinteilung | `Projekte.RessourcenEinteilung` (Plantafel, gepflegt) | `MitarbeiterEinteilung` ist ungenutzt, Abschnitt 4a |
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
