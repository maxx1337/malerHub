# WinWorker: Datenmodell (Nachschlagewerk)

Was steht in welcher WinWorker-Datenbank, und wie hängen die Tabellen zusammen? Dieses Dokument ist die
Referenz dafür. Wie wir dorthin gekommen sind und was noch offen ist, steht im Arbeitsdokument
[winworker-analyse.md](winworker-analyse.md); welche Spalten der Sync liest, in
[`queries.ts`](../packages/sync-winworker/src/source/queries.ts).

**Regeln:** nur Struktur, Zeilenzahlen und Trefferquoten. **Keine Inhalte** (keine Namen, Adressen,
Beispielzeilen).

**Quelle:** die anonymisierte Testkopie der echten Datenbanken (Backup vom 2026-12-15, Abschnitt 10 im
Arbeitsdokument), abgefragt über den Lese-Login. Der frühere DDL-Export (DBeaver) ist **keine Quelle mehr**. Tabellen
und Spalten stimmten zwar mit dem Server überein (2026-12-17 verglichen), die Prozeduren fehlten aber. Bei
Widerspruch gilt der Server.

**Kennzeichnung:** „belegt“ = auf dem Server bzw. mit Daten geprüft (Trefferquote im erzeugten Teil).
„Vermutung“ = aus Namen abgeleitet.

## Pflegen

Der Teil [Erzeugt](#erzeugt) wird nie von Hand geändert. Er kommt aus zwei Dateien:

| Datei | Inhalt | Wer pflegt |
|---|---|---|
| [`sql/tools/beziehungen.mjs`](../packages/sync-winworker/sql/tools/beziehungen.mjs) | welche Spalte auf welche Tabelle zeigt (WinWorker hat keine Fremdschlüssel) | von Hand |
| [`sql/tools/datenmodell.mjs`](../packages/sync-winworker/sql/tools/datenmodell.mjs) | liest Tabellen, Zeilen, Schlüssel; prüft jede Beziehung gegen die Daten; schreibt den Teil unten | Skript |

```sh
cd packages/sync-winworker/sql/tools
MSSQL_PORT=14340 MSSQL_USER=malerHub-sync MSSQL_PASSWORD=… node datenmodell.mjs              # Doku neu schreiben
MSSQL_PORT=14340 MSSQL_USER=malerHub-sync MSSQL_PASSWORD=… node datenmodell.mjs --nur-pruefen # nur ausgeben
```

- Läuft nur mit dem Lese-Login (bricht als `sa` ab), liest nur Metadaten und Zählungen, dauert etwa 1 Minute.
- **Neue Verknüpfung gefunden:** in `beziehungen.mjs` eintragen, Skript laufen lassen, beides committen.
  Unter ~90 % Treffer: Zuordnung zweifelhaft, mit `notiz` erklären oder anderes Ziel prüfen.
- **Neue WinWorker-Version:** Skript laufen lassen und im Diff auf neue/fehlende Tabellen und gesunkene
  Trefferquoten achten. Die DB-Version steht in der Tabelle „Datenbanken“.
- Wissen, das sich nicht prüfen lässt (Bedeutung, Eigenheiten), gehört in die Abschnitte oben.

## Datenbanken

WinWorker legt **pro Modul eine eigene Datenbank** an: `WinWorker_<Modul>_<Mandant>`. Der erste WinWorker-Mandant
heißt standardmäßig `Standard`, weitere bekommen einen frei gewählten Namen (z. B. `_Zweitmandant`). Auf dem
Server im Büro liegen DBs von drei WinWorker-Mandanten: `Standard` und zwei weiteren (hier „Mandant 2“ und
„Mandant 3“; echte Namen gehören nicht ins öffentliche Repo). Die Testkopie enthält nur `Standard`.

| Modul | Standard | Mandant 2 | Mandant 3 | Inhalt |
|---|:-:|:-:|:-:|---|
| Adressen | x | | | **alle Adressen** (`Kunden`), Ansprechpartner, Lieferanten-Zusatz, Termine, Kundenportal |
| Arbeitspakete | x | x | | Arbeitspakete (AP) zu Angebots-/Aufmaßpositionen, Ist-Stand-Meldungen |
| Betriebsdaten | x | x | | Firmenstamm: Bankkonten, Feiertage, Kostenstellen, Steuersätze, Benutzer/Rechte |
| DBErweiterung | x | x | | frei definierte Zusatzfelder je Objektart (`<Art>` + `<Art>_Schema`) |
| DatanormOtf | x | | | Lieferantenkataloge (Datanorm): Preise, Rabatt-/Warengruppen |
| Einstellungen | x | | | Programmeinstellungen (Key/Value), Profile; **gesperrt** (kann Zugangsdaten enthalten) |
| Mitschreibung | x | x | | Zeiterfassung (Stunden/Material), Lohnexport, Arbeitszeitkonten, **Mitarbeiterortungen** |
| MobileLog | x | x | | Synchronisationen/Aktivitäten der mobilen App |
| Personal | x | x | | Mitarbeitende (`LohnEmpfaenger`), Mobilgeräte, Lizenzen |
| Positionen | x | x | | Positionen von Angeboten/Aufträgen (LV), Aufmaß, Bestellpositionen |
| Projekte | x | x | | Projekte/Baustellen, Belege (`Bücher`), Kasse, Fibu, Dokumente, Pläne, Einteilung |
| Ressourcen | x | x | | Geräte/Fahrzeuge, Reservierungen, Zählerstände, Wartung |
| Revisionen | | x | x | (nicht bei Standard, Inhalt unbekannt) |
| SiebertScale | | x | x | (nicht bei Standard, Inhalt unbekannt) |
| Sperrungen | x | x | x | technische Datensatzsperren |
| Stammdaten | x | | | Material (Artikel), Leistungen, Lager, Sets, Seriennummern |
| Statistik | x | x | | verdichtete Auswertungen (Projektkosten/-stunden, Personal) |
| Telefonie | x | x | | Anrufe, Rufnummern |
| Workflow | x | x | | Aufgaben, Ereignisse, Notizen |

`Adressen`, `DatanormOtf`, `Einstellungen`, `Stammdaten` gibt es nur als `_Standard` (Vermutung: gemeinsam für
alle WinWorker-Mandanten; in `Kunden`, `Projekte`, `Material` gibt es keine Mandantenspalte, belegt).
**Folge für den Sync:** Für einen anderen Mandanten als `Standard` fehlen diese DBs unter dem eigenen Namen. Der
Sync bricht dann mit der Liste der fehlenden DBs ab. Ob er stattdessen die `_Standard`-DBs lesen darf, ist erst
zu klären (Arbeitsdokument, Abschnitt 8). Mandant 3 hat nur `Revisionen`, `SiebertScale`, `Sperrungen`.

## Kernobjekte und Verknüpfungen

```mermaid
erDiagram
  KUNDEN ||--o{ PROJEKTE : "KundenIndex (Kunde), lObjektIndex (Objekt)"
  KUNDEN ||--o{ ANSPRECHPARTNER : "lAdrIndex"
  PROJEKTE ||--o| PROJEKT_INFO : "lProjektIndex"
  PROJEKTE ||--o{ BUECHER : "ProjektIndex (Belege)"
  PROJEKTE ||--o{ ANGPOS : "PrjIndex (LV-Positionen)"
  ANGPOS ||--o{ ANGPOS_MATERIAL : "uUniquePosId"
  PROJEKTE ||--o{ ANGPOS_MATERIAL : "PrjIndex"
  MATERIAL ||--o{ ANGPOS_MATERIAL : "StammIndex (0 = freier Text)"
  PROJEKTE ||--o{ STUNDENMITSCHREIBUNG : "ProjektIndex"
  LOHNEMPFAENGER ||--o{ STUNDENMITSCHREIBUNG : "MAIndex"
```

Alle Verbindungen im Bild sind belegt (100 % Treffer, siehe [Erzeugt](#erzeugt)). Personen hängen an Projekten
fast nur über die Stundenmitschreibung; `lMABaustelle` ist einmal gesetzt, `lMASachbearbeiter` nie.

| Objekt | Tabelle | Schlüssel | Hinweise |
|---|---|---|---|
| Adresse (Kunde, Objekt, Planer, Lieferant) | `Adressen.Kunden` | `StammIndex`, `gID` | Art über `lKundenNr`/`lObjektNr`/`lPlanerNr`/`lLieferantenNr` > 0; Firma/Person über `AnFirma` (uneinheitlich gepflegt) |
| Ansprechpartner | `Adressen.Ansprechpartner` | `StammIndex` | `lAdrIndex` → Adresse |
| Projekt/Baustelle | `Projekte.Projekte` | `ProjektIndex` | Nummer `sProjektNummer`, Name `sProjekt`; aktiv = `bAktiv`; intern = `bUnproduktiv` |
| Adressblöcke je Projekt | `Projekte.[Projekt Info]` | `lProjektIndex` | Blöcke R(echnung), O(bjekt), P(lanung), L(eistungsempfänger): Verweis `l?Adr` + Textzeilen `s?1…7` |
| Beleg (Angebot, Auftrag, Rechnung …) | `Projekte.Bücher` | `gID` | `ProjektIndex` → Projekt; viele Tabellen verweisen per `gBuchID` |
| LV-Position | `Positionen.AngPos` (+ `AngPos_Material`, `_Lohn`, `_Text` …) | `uUniquePosId` | `PrjIndex` → Projekt; Art in `ItemClassID`, `Buchart` (Codes siehe unten); zu einer Position gehören viele Materialzeilen |
| Aufmaßposition | `Positionen.AufPos` | `uUniquePosId` | |
| Artikel | `Stammdaten.Material` | `StammIndex` | Artikelnummer `sCalcDNArtikelNr` (Datanorm, nicht eindeutig) |
| Leistung | `Stammdaten.LMaterial` u. a. | `LeistungsIndex` | Material innerhalb einer Leistung |
| Mitarbeitende | `Personal.LohnEmpfaenger` | `StammIndex`, `gID` | aktiv = `Abgang` leer/1800-01-01/künftig; `GehaltsEmpfaenger` ist leer |
| Stunden | `Mitschreibung.Stundenmitschreibung` | | `ProjektIndex`, `MAIndex`; enthält Geodaten |
| Ressource (Gerät, Fahrzeug) | `Ressourcen.Ressourcen` | `gID` | |

## Muster und Eigenheiten

- **Keine Fremdschlüssel** (auch keine Unique- oder Check-Constraints, auf dem Server geprüft). Beziehungen nur
  über Namen, daher die geprüfte Liste unten.
- **Prozeduren:** je 30 `dt_*` in Adressen, Arbeitspakete, Mitschreibung, Workflow. Das sind Hilfsprozeduren
  alter SQL-Server-Werkzeuge (Datenbankdiagramme, Quellcodeverwaltung, gehört zur Tabelle `dtproperties`), als
  System-Objekt markiert (`is_ms_shipped = 1`), daher in vielen Werkzeugen unsichtbar. Keine WinWorker-Fachlogik,
  keine Trigger, keine Funktionen. Eine Sicht: `Projekte.DokumentenManagement_Calc_Projekte`. Der Lese-Login darf
  nichts davon ausführen; der Start-Check des Sync prüft auch System-markierte Objekte.
- **Ungarische Notation:** `s` Text, `l`/`n` Ganzzahl, `b` bit, `dz` Datum/Zeit, `d`/`f` Dezimal, `c` Geldbetrag,
  `g` GUID, `e` Enum (Code), `CRC…` Prüfsumme. Ältere Spalten ohne Präfix (`Aufgenommen`, `Geändert`).
- **Schlüssel:** ältere Tabellen `StammIndex`/`ProjektIndex` (int), neuere `gID` (GUID). Verweise `l<Ding>Index`
  bzw. `<Ding>Index` (int), `g<Ding>ID` (GUID). Gleiche Bedeutung, unterschiedliche Schreibweise
  (`lProjektIndex`, `lProjektindex`, `ProjektIndex`, `PrjIndex`).
- **Kein Verweis** = `0` (int) bzw. leere GUID, selten `NULL`.
- **Kein Datum** = `1800-01-01` (z. B. `dzStart`, `dzEnde`, `Abgang`, `Aufgenommen` alter Positionen).
- **`bit`-Spalten** sind oft `NULL` → immer `ISNULL(x, 0)`.
- **Freier Text statt Verweis:** In `AngPos_Material` haben 36.000 von 81.000 Materialpositionen keinen Artikel.
- **Zeitstempel** `Aufgenommen`/`Geändert` bzw. `dzAufgenommen`/`dzGeaendert` in fast allen Stammtabellen
  (Grundlage für spätere Delta-Syncs).
- **In jeder DB:** `Versionskontrolle` (`Versionsnummer`, `sDBStrukturMD5`, `sDBTyp`, `gDBGuid`; erkennt
  WinWorker-Updates), außerdem `LogDBAction`, `Sperrungen`, `Zugriff` (technisch).
- **Musterdaten:** `bIstMusterdatensatz` in `Kunden`, `LohnEmpfaenger`, `Material`.
- **Suchbaum:** `sSuchbaum1…10` = frei belegbare Kategorien.
- **Sortierungen:** meist `Latin1_General_CI_AS`, einzelne Spalten und DBs `SQL_Latin1_General_CP1_CI_AS`.
  Text-Vergleiche oder `UNION` über DB-Grenzen brauchen `COLLATE DATABASE_DEFAULT` (sonst Fehler 451).
- **Leer, also nicht genutzt** (Testkopie): `Rapport_Positionen`, `Materialanforderungen`,
  `Personal.GehaltsEmpfaenger`, `Statistik.ProtokollLagerbewegungen`.
- **Einteilung:** gepflegt ist `Projekte.RessourcenEinteilung` (Plantafel, reale Termine in `dzRealerStartTermin`/
  `dzRealerEndTermin`). `Projekte.MitarbeiterEinteilung` hat 1.780 Zeilen, aber nur eine Sammelbuchung (`lMAIndex = 0`)
  und ist ungenutzt (früher irrtümlich als leer geführt). Einzelheiten: [winworker-analyse.md](winworker-analyse.md), Abschnitt 4a.
- **Belegarten (`Buchart`):** 0 Kalkulation, 2 Angebot, 3 Auftragsbestätigung, 4 Blankett, 5 Lieferschein,
  6 Abschlagsrechnung, 7 Rechnung, 8 Gutschrift, 13 Mahnung, 14 Aufmaß, 15 Nachtragsangebot, 16 Bestellung,
  17 Auftragssteuerung, 19 Stornorechnung (über die Beleg-Tabellen der DB `Projekte` zugeordnet). Positionen hängen
  über `gBuchID` am Beleg; `AngPos.uUniquePosId` ist je Beleg nicht eindeutig, `lCounter` schon.

## Datenschutz

| Tabelle | Warum heikel | Regel |
|---|---|---|
| `Mitschreibung.Mitarbeiterortungen`, Geo-Spalten der Stundenmitschreibung | Bewegungsdaten | nie übernehmen |
| `Personal.LohnEmpfaenger` | Geburtsdatum, Adresse, Lohn, Passwörter | nur Name, Personalnummer, Abgang |
| `Einstellungen.Einstellungen`, Geheimnis-Spalten | Zugangsdaten | per `DENY` gesperrt (Arbeitsdokument, Abschnitt 6) |
| `Adressen.Kunden` | Kontakt-, Bank-, Steuerdaten | nur Name |

## Erzeugt

<!-- datenmodell:start -->

_Erzeugt am 2026-12-16 mit `packages/sync-winworker/sql/tools/datenmodell.mjs` (Mandant `Standard`). Nicht von Hand ändern._

### Datenbanken

| Modul | DB-Version | Tabellen | davon mit Daten | Zeilen | Prozeduren (davon dt_*) | Sichten | Funktionen | Trigger |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| Adressen | 243 | 28 | 12 | 20.963 | 30 (30) | 0 | 0 | 0 |
| Arbeitspakete | 243 | 11 | 8 | 140.799 | 30 (30) | 0 | 0 | 0 |
| Betriebsdaten | 243 | 26 | 19 | 5.392 | 0 (0) | 0 | 0 | 0 |
| DatanormOtf | 243 | 11 | 7 | 184.869 | 0 (0) | 0 | 0 | 0 |
| DBErweiterung | 243 | 24 | 18 | 71 | 0 (0) | 0 | 0 | 0 |
| Einstellungen | 243 | 4 | 3 | 57.735 | 0 (0) | 0 | 0 | 0 |
| Mitschreibung | 243 | 35 | 18 | 1.224.387 | 30 (30) | 0 | 0 | 0 |
| MobileLog | 243 | 4 | 2 | 59 | 0 (0) | 0 | 0 | 0 |
| Personal | 243 | 14 | 11 | 1.602 | 0 (0) | 0 | 0 | 0 |
| Positionen | 243 | 23 | 12 | 486.037 | 0 (0) | 0 | 0 | 0 |
| Projekte | 243 | 113 | 41 | 135.761 | 0 (0) | 1 | 0 | 0 |
| Ressourcen | 243 | 18 | 11 | 6.162 | 0 (0) | 0 | 0 | 0 |
| Sperrungen | 243 | 2 | 1 | 1 | 0 (0) | 0 | 0 | 0 |
| Stammdaten | 243 | 58 | 22 | 840.013 | 0 (0) | 0 | 0 | 0 |
| Statistik | 243 | 14 | 10 | 44.557 | 0 (0) | 0 | 0 | 0 |
| Telefonie | 243 | 8 | 5 | 5.401 | 0 (0) | 0 | 0 | 0 |
| Workflow | 243 | 16 | 13 | 4.880 | 30 (30) | 0 | 0 | 0 |

`dt_*` = Hilfsprozeduren alter SQL-Server-Werkzeuge (Datenbankdiagramme, Quellcodeverwaltung), keine WinWorker-Fachlogik.

### Beziehungen (geprüft)

Gesetzt = Zeilen mit Wert ≠ 0/leer. Treffer = davon im Ziel gefunden. Sortiert nach Ziel, dann Trefferquote; „–“ = nie gesetzt.

| Quelle | → Ziel | gesetzt | verschieden | Treffer | Hinweis |
|---|---|--:|--:|--:|---|
| `Telefonie.MSN.lAspIndex` | `Adressen.Ansprechpartner.StammIndex` | 16 | 10 | 100 % | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Projekte.lKundeASP` | `Adressen.Ansprechpartner.StammIndex` | 566 | 36 | 66 % | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Bücher.lKundeASP` | `Adressen.Ansprechpartner.StammIndex` | 1.001 | 39 | 59 % | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Bücher.lLeistungsempfaengerASP` | `Adressen.Ansprechpartner.StammIndex` | 0 | 0 | – | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Bücher.lObjektASP` | `Adressen.Ansprechpartner.StammIndex` | 0 | 0 | – | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Bücher.lPlanungASP` | `Adressen.Ansprechpartner.StammIndex` | 0 | 0 | – | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Projektbeziehungen.lAspIndex` | `Adressen.Ansprechpartner.StammIndex` | 0 | 0 | – | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Projekte.lLeistungsempfaengerASP` | `Adressen.Ansprechpartner.StammIndex` | 0 | 0 | – | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Projekte.lObjektASP` | `Adressen.Ansprechpartner.StammIndex` | 0 | 0 | – | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Projekte.Projekte.lPlanungASP` | `Adressen.Ansprechpartner.StammIndex` | 0 | 0 | – | Ansprechpartner (lAdrIndex → Kunden); Lücken vermutlich gelöschte Ansprechpartner |
| `Adressen.Ansprechpartner.lAdrIndex` | `Adressen.Kunden.StammIndex` | 91 | 44 | 100 % |  |
| `Adressen.WeitereEmailAdressen.lAdrStammIndex` | `Adressen.Kunden.StammIndex` | 10 | 9 | 100 % |  |
| `DatanormOtf.Lieferanten.lAdrStammIndex` | `Adressen.Kunden.StammIndex` | 2 | 2 | 100 % |  |
| `Positionen.AngPos_Material.lLieferAdrIndex` | `Adressen.Kunden.StammIndex` | 50.321 | 6 | 100 % |  |
| `Projekte.Bestellwesen.lLieferAdrIndex` | `Adressen.Kunden.StammIndex` | 2 | 1 | 100 % |  |
| `Projekte.Bücher.lPlanungIndex` | `Adressen.Kunden.StammIndex` | 1 | 1 | 100 % |  |
| `Projekte.Medienkatalog_Historie.lKundenIndex` | `Adressen.Kunden.StammIndex` | 6 | 4 | 100 % |  |
| `Projekte.Medienkatalog.lKundenIndex` | `Adressen.Kunden.StammIndex` | 4 | 4 | 100 % |  |
| `Projekte.Plaene.lKundenIndex` | `Adressen.Kunden.StammIndex` | 1 | 1 | 100 % |  |
| `Projekte.Projekt Info.lOAdr` | `Adressen.Kunden.StammIndex` | 5 | 4 | 100 % |  |
| `Projekte.Projekt Info.lPAdr` | `Adressen.Kunden.StammIndex` | 1 | 1 | 100 % |  |
| `Projekte.Projekte.lObjektIndex` | `Adressen.Kunden.StammIndex` | 5 | 4 | 100 % |  |
| `Projekte.Projekte.lPlanungIndex` | `Adressen.Kunden.StammIndex` | 1 | 1 | 100 % |  |
| `Ressourcen.Ressourcen.lHerstellerAdressIndex` | `Adressen.Kunden.StammIndex` | 6 | 3 | 100 % |  |
| `Stammdaten.Material_Preishistorie.lLieferantenIndex` | `Adressen.Kunden.StammIndex` | 195.936 | 6 | 100 % | Lieferant |
| `Stammdaten.MatLieferInfo_LIdx.LieferantenIndex` | `Adressen.Kunden.StammIndex` | 387 | 4 | 100 % | Lieferant |
| `Stammdaten.MatLieferInfo_MIdx.LieferantenIndex` | `Adressen.Kunden.StammIndex` | 179.929 | 6 | 100 % | Lieferant |
| `Statistik.Leistung.KundenIndex` | `Adressen.Kunden.StammIndex` | 12.982 | 584 | 100 % |  |
| `Statistik.Material.KundenIndex` | `Adressen.Kunden.StammIndex` | 12.504 | 628 | 100 % |  |
| `Statistik.Personal.KundenIndex` | `Adressen.Kunden.StammIndex` | 1.810 | 439 | 100 % |  |
| `Telefonie.Anrufe.lKundenIndex` | `Adressen.Kunden.StammIndex` | 742 | 144 | 100 % |  |
| `Workflow.WorkflowEvents.lAdrIndex` | `Adressen.Kunden.StammIndex` | 21 | 11 | 100 % |  |
| `Adressen.Properties.KundenIndex` | `Adressen.Kunden.StammIndex` | 4.550 | 1.759 | 100 % |  |
| `Projekte.Bücher.KundenIndex` | `Adressen.Kunden.StammIndex` | 8.107 | 1.264 | 100 % |  |
| `Statistik.Historie Bücher.KundenIndex` | `Adressen.Kunden.StammIndex` | 1.534 | 400 | 100 % |  |
| `Projekte.Projekt Info.lRAdr` | `Adressen.Kunden.StammIndex` | 4.567 | 1.378 | 100 % |  |
| `Projekte.Projekte.KundenIndex` | `Adressen.Kunden.StammIndex` | 4.567 | 1.378 | 100 % |  |
| `Projekte.Projekte.lEndkunde` | `Adressen.Kunden.StammIndex` | 4.567 | 1.379 | 100 % |  |
| `Workflow.Relations_PrjAdr.lAdrIndex` | `Adressen.Kunden.StammIndex` | 4.591 | 1.381 | 100 % |  |
| `Telefonie.MSN.lWinWorkerStammIndex` | `Adressen.Kunden.StammIndex` | 2.867 | 1.835 | 100 % |  |
| `Projekte.Briefe Historie.lAdrIndex` | `Adressen.Kunden.StammIndex` | 6.752 | 1.309 | 99 % |  |
| `Projekte.Briefe.KundenIndex` | `Adressen.Kunden.StammIndex` | 1.468 | 513 | 96 % |  |
| `Projekte.Bücher.lObjektIndex` | `Adressen.Kunden.StammIndex` | 10 | 5 | 90 % |  |
| `Projekte.Bücher.lLieferantIndex` | `Adressen.Kunden.StammIndex` | 689 | 282 | 2 % | Ziel unklar: in Bücher kaum Treffer, auch nicht in Adressen.Lieferanten |
| `Adressen.Adress_Container_Elemente.lKundenIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Adressen.Kunden_BlacklistGespraechspartnervorschlaege.lAdrStammIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Adressen.Kunden_Portalzugang_Bucharten.lAdrStammIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Adressen.Kunden_Portalzugang.lAdrStammIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Belegnummern.lKundenIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Bücher.lLeistungsempfaengerIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Dokumentenmanagement_Splits.lAdrIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.DokumentenManagement.lAbsenderIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.DokumentenManagement.lAdrIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Eingangsbelege.lVonAdrIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Kassenvorgang.lKundenIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Projekt Info.lLAdr` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Projektbeziehungen.lAdrIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Projekte.Projekte.lLeistungsempfaengerIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Stammdaten.AdrPreise.lAdrIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – |  |
| `Stammdaten.MsdSets_Leistungen_Material.lLieferantIndex` | `Adressen.Kunden.StammIndex` | 0 | 0 | – | Ziel unklar: in Bücher kaum Treffer, auch nicht in Adressen.Lieferanten |
| `Adressen.Termine_Erinnerungen.gTerminID` | `Adressen.Termine.gID` | 0 | 0 | – |  |
| `Adressen.Termine_Mitarbeiter.gTerminID` | `Adressen.Termine.gID` | 0 | 0 | – |  |
| `Personal.LohnEmpfaenger.gFeiertagsgruppeID` | `Betriebsdaten.Feiertagsgruppen.gID` | 0 | 0 | – |  |
| `Betriebsdaten.Identities.nMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 36 | 36 | 100 % |  |
| `Mitschreibung.Arbeitszeitkonto_Tagessummen.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 67.363 | 58 | 100 % |  |
| `Mitschreibung.Buchungsregeln_Mitarbeiter.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 27 | 23 | 100 % |  |
| `Mitschreibung.Materialmitschreibung.lMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 2 | 1 | 100 % |  |
| `Personal.MandantenMitarbeiterIDs.lMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 40 | 40 | 100 % |  |
| `Personal.MobileLizenzenZuweisung.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 16 | 16 | 100 % |  |
| `Personal.MobileUnits.lVorgabeMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 18 | 17 | 100 % |  |
| `Projekte.Projekte_Mitarbeiterstatus.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 140 | 19 | 100 % |  |
| `Projekte.Projekte.lMABaustelle` | `Personal.LohnEmpfaenger.StammIndex` | 1 | 1 | 100 % |  |
| `Mitschreibung.LogMSAction.lMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 579.031 | 73 | 100 % |  |
| `Projekte.RessourcenEinteilung.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 5.956 | 54 | 100 % |  |
| `Mitschreibung.StundenmitschreibungUnverarbeitet.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 86.242 | 59 | 100 % |  |
| `Mitschreibung.Stundenmitschreibung.MAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 101.255 | 73 | 100 % |  |
| `Stammdaten.LohnInfo.PersonIndex` | `Personal.LohnEmpfaenger.StammIndex` | 341 | 9 | 99 % |  |
| `Mitschreibung.Urlaubszeitkonto.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 8.252 | 80 | 99 % |  |
| `Personal.MobileUnit_MitarbeiterZuteilung.lMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 653 | 39 | 98 % |  |
| `Projekte.Projekte.lMABetrieb` | `Personal.LohnEmpfaenger.StammIndex` | 4 | 4 | 75 % |  |
| `Ressourcen.Ressourcen_Zaehlerstaende.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 2 | 2 | 50 % |  |
| `Adressen.IdsLogins.lLohnempfaengerIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Adressen.Termine_Erinnerungen.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Adressen.Termine_Mitarbeiter.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Mitschreibung.Arbeitszeitkonten.MAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Mitschreibung.Mitarbeiterortungen.nMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Personal.LizenzenZuweisung.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Projekte.Bestellwesen.lAusgegebenAnIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Projekte.Bestellwesen.lRueckgabeDurchIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Projekte.Materialanforderungen.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Projekte.MitarbeiterEinteilung.lMAIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Projekte.Projekte_Zugriffsrechte.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Projekte.Projekte.lMASachbearbeiter` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Projekte.Rapport_Positionen.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Ressourcen.Fahrzeuge.lFahrerMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Ressourcen.Ressourcen_Reservierungen.lMitarbeiterIndex` | `Personal.LohnEmpfaenger.StammIndex` | 0 | 0 | – |  |
| `Personal.MobileUnit_Mandantenzuordnung.gMobileUnitGuid` | `Personal.MobileUnits.gMobileUnitGuid` | 20 | 20 | 100 % | Mobilgerät; Zuteilungen bleiben nach dem Löschen eines Geräts stehen (Vermutung) |
| `Projekte.MitarbeiterEinteilung.gMobileUnitGuid` | `Personal.MobileUnits.gMobileUnitGuid` | 1.780 | 20 | 100 % | Mobilgerät; Zuteilungen bleiben nach dem Löschen eines Geräts stehen (Vermutung) |
| `Personal.MobileUnit_MitarbeiterZuteilung.gMobileUnitGuid` | `Personal.MobileUnits.gMobileUnitGuid` | 666 | 86 | 26 % | Mobilgerät; Zuteilungen bleiben nach dem Löschen eines Geräts stehen (Vermutung) |
| `Arbeitspakete.APAngPos.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 10.945 | 713 | 100 % | Angebotsposition (LV) |
| `Mitschreibung.Stundenmitschreibung.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 153 | 36 | 100 % | Angebotsposition (LV) |
| `Mitschreibung.StundenmitschreibungUnverarbeitet.lPositionUniquePosID` | `Positionen.AngPos.uUniquePosId` | 149 | 36 | 100 % | Angebotsposition (LV) |
| `Positionen.AngPos_Arbeitsanweisung.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 1 | 1 | 100 % | Angebotsposition (LV) |
| `Positionen.AngPos_Fremd.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 2 | 2 | 100 % | Angebotsposition (LV) |
| `Positionen.AngPos_Lohn.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 56.523 | 1.325 | 100 % | Angebotsposition (LV) |
| `Positionen.AngPos_Material.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 81.268 | 1.627 | 100 % | Angebotsposition (LV) |
| `Positionen.AngPos_Text.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 89.401 | 1.586 | 100 % | Angebotsposition (LV) |
| `Positionen.AufPos_Massketten.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 101.442 | 968 | 92 % | Angebotsposition (LV) |
| `Arbeitspakete.APInfo.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Mitschreibung.Materialmitschreibung.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Mitschreibung.StundenZumNachweis.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Positionen.AngPos_AfMEL.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Positionen.AngPos_RSV.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Positionen.AngPos_SoKo.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Positionen.AngPos_Tool.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Positionen.DigiArbeitsplaene.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Stammdaten.SerienNrVerwendung.uUniquePosId` | `Positionen.AngPos.uUniquePosId` | 0 | 0 | – | Angebotsposition (LV) |
| `Arbeitspakete.APAufPos.uUniquePosId` | `Positionen.AufPos.uUniquePosId` | 14.996 | 242 | 100 % | Aufmaßposition |
| `DBErweiterung.Abschlagsrechnung.gBuchID` | `Projekte.Bücher.gID` | 1 | 1 | 100 % | Beleg (Angebot, Rechnung …) |
| `DBErweiterung.Angebot.gBuchID` | `Projekte.Bücher.gID` | 1 | 1 | 100 % | Beleg (Angebot, Rechnung …) |
| `DBErweiterung.Rechnung.gBuchID` | `Projekte.Bücher.gID` | 1 | 1 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_Arbeitsanweisung.gBuchID` | `Projekte.Bücher.gID` | 1 | 1 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_Fremd.gBuchID` | `Projekte.Bücher.gID` | 2 | 2 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_Lohn.gBuchID` | `Projekte.Bücher.gID` | 56.523 | 5.097 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_Material.gBuchID` | `Projekte.Bücher.gID` | 81.268 | 5.486 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_Text.gBuchID` | `Projekte.Bücher.gID` | 99.096 | 5.823 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos.gBuchID` | `Projekte.Bücher.gID` | 125.840 | 5.854 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AufPos_Massketten.gBuchID` | `Projekte.Bücher.gID` | 101.442 | 1.590 | 100 % | Beleg (Angebot, Rechnung …) |
| `Positionen.AufPos.gBuchID` | `Projekte.Bücher.gID` | 21.753 | 1.592 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Abschlagsrechnung.gBuchID` | `Projekte.Bücher.gID` | 472 | 472 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Abzüge.gBuchID` | `Projekte.Bücher.gID` | 304 | 291 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Angebot.gBuchID` | `Projekte.Bücher.gID` | 2.827 | 2.827 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Aufmaß.gBuchID` | `Projekte.Bücher.gID` | 1.599 | 1.599 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Auftragsbestätigung.gBuchID` | `Projekte.Bücher.gID` | 37 | 37 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Auftragssteuerung.gBuchID` | `Projekte.Bücher.gID` | 26 | 26 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Bestellung.gBuchID` | `Projekte.Bücher.gID` | 11 | 11 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Blankett.gBuchID` | `Projekte.Bücher.gID` | 20 | 20 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Bücher Kalkulation.gBuchID` | `Projekte.Bücher.gID` | 6.509 | 5.874 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Gutschrift.gBuchID` | `Projekte.Bücher.gID` | 19 | 19 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Kalkulation.gBuchID` | `Projekte.Bücher.gID` | 31 | 31 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Lieferschein.gBuchID` | `Projekte.Bücher.gID` | 6 | 6 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Mahnung.gBuchID` | `Projekte.Bücher.gID` | 2 | 2 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Nachtragsangebot.gBuchID` | `Projekte.Bücher.gID` | 163 | 163 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Rechnung.gBuchID` | `Projekte.Bücher.gID` | 2.889 | 2.889 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Stornorechnung.gBuchID` | `Projekte.Bücher.gID` | 8 | 8 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.ZuordnungKTOBewegung.gBuchID` | `Projekte.Bücher.gID` | 2.845 | 2.713 | 100 % | Beleg (Angebot, Rechnung …) |
| `Statistik.Historie Preise.gBuchID` | `Projekte.Bücher.gID` | 2.346 | 1.326 | 100 % | Beleg (Angebot, Rechnung …) |
| `Statistik.Historie Bücher.gBuchID` | `Projekte.Bücher.gID` | 1.536 | 1.536 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.Bücher Historie.gBuchID` | `Projekte.Bücher.gID` | 39.058 | 7.495 | 100 % | Beleg (Angebot, Rechnung …) |
| `Projekte.LogPrjAction.gBuchID` | `Projekte.Bücher.gID` | 35.169 | 7.172 | 98 % | Beleg (Angebot, Rechnung …) |
| `Statistik.Personal.gBuchID` | `Projekte.Bücher.gID` | 1.810 | 1.248 | 98 % | Beleg (Angebot, Rechnung …) |
| `Statistik.Material.gBuchID` | `Projekte.Bücher.gID` | 12.505 | 1.792 | 87 % | Statistik behält auch gelöschte Belege (Vermutung) |
| `Statistik.Leistung.gBuchID` | `Projekte.Bücher.gID` | 12.986 | 1.685 | 84 % | Statistik behält auch gelöschte Belege (Vermutung) |
| `DBErweiterung.Aufmaß.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `DBErweiterung.Nachtragsangebot.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_AfMEL.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_Fenster.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_RSV.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_SoKo.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Positionen.AngPos_Tool.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.AbZuzuege.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Aufwandsliste.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Checkliste.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.DatevFibuReplikation_Buchungen.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Fibu Übergabeprotokoll.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.IdsArchiv.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Kassenjournal.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Leistungsstand.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Nachkalkulation.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Zahlungsplan.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Zeitvorgabe.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Zwischenkalkulation.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Stammdaten.SerienNrVerwendung.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Statistik.ProtokollLagerbewegungen.gBuchID` | `Projekte.Bücher.gID` | 0 | 0 | – | Beleg (Angebot, Rechnung …) |
| `Projekte.Plaene_Markierungen_Medien.gPlanID` | `Projekte.Plaene.gID` | 0 | 0 | – |  |
| `Projekte.Plaene_Markierungen.gPlanID` | `Projekte.Plaene.gID` | 0 | 0 | – |  |
| `Adressen.Termine_Kategorien.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 1 | 1 | 100 % |  |
| `Arbeitspakete.HistorieIstStandMeldung.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 5.393 | 3.641 | 100 % |  |
| `Mitschreibung.Materialmitschreibung.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 679 | 54 | 100 % |  |
| `Mitschreibung.MMS removal Log.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 19 | 3 | 100 % |  |
| `Mitschreibung.Urlaubszeitkonto.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 2.401 | 1 | 100 % |  |
| `Mitschreibung.Vorbelegungsregeln.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 1 | 1 | 100 % |  |
| `Positionen.AngPos_Arbeitsanweisung.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 1 | 1 | 100 % |  |
| `Positionen.AngPos_Fremd.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 2 | 2 | 100 % |  |
| `Positionen.AngPos_Lohn.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 56.523 | 3.426 | 100 % |  |
| `Positionen.AngPos_Material.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 81.268 | 3.734 | 100 % |  |
| `Positionen.AngPos_Text.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 99.096 | 3.842 | 100 % |  |
| `Positionen.AngPos.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 125.840 | 3.857 | 100 % |  |
| `Positionen.AufPos_Massketten.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 101.442 | 1.590 | 100 % |  |
| `Positionen.AufPos.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 21.753 | 1.592 | 100 % |  |
| `Projekte.Briefe.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 928 | 681 | 100 % |  |
| `Projekte.Bücher.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 8.110 | 4.019 | 100 % |  |
| `Projekte.Historie_Projektabschluss.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 30 | 13 | 100 % |  |
| `Projekte.Medienkatalog_Historie.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 5 | 3 | 100 % |  |
| `Projekte.Medienkatalog.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 3 | 3 | 100 % |  |
| `Projekte.MitarbeiterEinteilung.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 1.780 | 89 | 100 % |  |
| `Projekte.Plaene.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 2 | 2 | 100 % |  |
| `Projekte.Projekt Info.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 4.571 | 4.571 | 100 % |  |
| `Projekte.Projekte_Mitarbeiterstatus.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 140 | 47 | 100 % |  |
| `Projekte.Projekte.lProjektzweigVonProjekt` | `Projekte.Projekte.ProjektIndex` | 1 | 1 | 100 % | Projektzweig |
| `Projekte.RessourcenProjekte.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 179 | 179 | 100 % |  |
| `Ressourcen.Bewegungshistorie.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 2 | 1 | 100 % |  |
| `Ressourcen.Ressourcen_Aktionen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 1 | 1 | 100 % |  |
| `Statistik.Projektkosten verdichtet.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 10.789 | 1.441 | 100 % |  |
| `Workflow.WorkflowEvents.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 43 | 34 | 100 % |  |
| `Mitschreibung.StundenmitschreibungUnverarbeitet.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 86.242 | 1.387 | 100 % |  |
| `Mitschreibung.LogMSAction.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 579.198 | 1.468 | 100 % |  |
| `Mitschreibung.SMS removal Log.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 378.546 | 1.398 | 100 % |  |
| `Mitschreibung.Stundenmitschreibung.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 101.256 | 1.434 | 100 % |  |
| `Projekte.Bücher Historie.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 39.058 | 4.031 | 100 % |  |
| `Projekte.LogPrjAction.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 41.913 | 4.521 | 100 % |  |
| `Workflow.Relations_PrjAdr.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 4.591 | 4.581 | 100 % |  |
| `Projekte.Projekte_MobileHerkuenfte.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 259 | 259 | 100 % |  |
| `Projekte.RessourcenEinteilung.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 5.956 | 164 | 98 % |  |
| `Mitschreibung.Buchungsregeln_Zeiten.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Mitschreibung.FahrtzonenZuordnungen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Mitschreibung.Kostenschätzung.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Mitschreibung.Mitarbeiterortungen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Mitschreibung.StundenZumNachweis.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Personal.MobileUnit_Mandantenzuordnung.lVorgabeProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Positionen.AngPos_AfMEL.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Positionen.AngPos_Fenster.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Positionen.AngPos_RSV.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Positionen.AngPos_SoKo.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Positionen.AngPos_Tool.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Positionen.DigiArbeitsplaene.PrjIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Positionen.DigiAuftraege.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Anzahlungen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Belegnummern.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Bestellwesen.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.BevorzugterProjektLieferant.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.DokumentenManagement_Projekte.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Dokumentenmanagement_Splits.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.DokumentenManagement.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.EdifactBelege_Positionen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Eingangsbelege_Kontierung.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Fibu Kostenstellen Projekte.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Holzliste.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.IdsArchiv.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Kassenjournal.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Kassenvorgang.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Materialanforderungen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.MHWAbwesenheitsartZuordnung.lWinWorkerProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Objektpreis.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Plattenliste_Bauteile.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Plattenliste_Materialien.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Plattenliste.lProjektindex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.ProjektAttachements.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Projektbeziehungen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Projekte_Gewerke.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Projekte_Verrechnungssaetze.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Projekte_Zugriffsrechte.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Properties.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.Rapport.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Projekte.StandDerAbrechnung.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Ressourcen.Ressourcen_Reservierungen.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Statistik.Leistung.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Statistik.Material.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Statistik.Personal.lProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Statistik.ProtokollLagerbewegungen.ProjektIndex` | `Projekte.Projekte.ProjektIndex` | 0 | 0 | – |  |
| `Ressourcen.Bewegungshistorie.gRessourceID` | `Ressourcen.Ressourcen.gID` | 1.708 | 134 | 100 % | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.Ressourcen_Zaehlerstaende.gRessourceID` | `Ressourcen.Ressourcen.gID` | 2 | 2 | 100 % | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.Termine.gRessourceID` | `Ressourcen.Ressourcen.gID` | 305 | 221 | 100 % | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.Ressourcen_Aktionen.gRessourceID` | `Ressourcen.Ressourcen.gID` | 1.397 | 160 | 83 % | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.Fahrzeuge.gRessourceID` | `Ressourcen.Ressourcen.gID` | 0 | 0 | – | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.FAQ.gRessourceID` | `Ressourcen.Ressourcen.gID` | 0 | 0 | – | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.Ressourcen_Reservierungen.gRessourceID` | `Ressourcen.Ressourcen.gID` | 0 | 0 | – | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.Sets_Positionen.gRessourceID` | `Ressourcen.Ressourcen.gID` | 0 | 0 | – | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Ressourcen.SuchbaumZuordnung.gRessourceID` | `Ressourcen.Ressourcen.gID` | 0 | 0 | – | Lücken in Aktionen vermutlich gelöschte Ressourcen |
| `Stammdaten.AlternativeMaterialien.lMaterialStammIndex` | `Stammdaten.Material.StammIndex` | 32.100 | 1.979 | 100 % |  |
| `Stammdaten.LMaterial.MaterialIndex` | `Stammdaten.Material.StammIndex` | 221 | 74 | 100 % |  |
| `Stammdaten.Material_Preishistorie.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 195.962 | 179.832 | 100 % |  |
| `Stammdaten.MatLieferInfo_MIdx.MaterialIndex` | `Stammdaten.Material.StammIndex` | 183.030 | 182.942 | 100 % |  |
| `Stammdaten.LMaterialIndex.MaterialIndex` | `Stammdaten.Material.StammIndex` | 2.319 | 806 | 100 % |  |
| `Positionen.AngPos_Material.StammIndex` | `Stammdaten.Material.StammIndex` | 45.232 | 604 | 100 % | Materialposition → Artikel; 0 = freier Text ohne Artikel |
| `Mitschreibung.Materialmitschreibung.MaterialIndex` | `Stammdaten.Material.StammIndex` | 597 | 202 | 97 % |  |
| `Projekte.BevorzugterProjektLieferant.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Projekte.EdifactBelege_Positionen.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Projekte.Materialanforderungen.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Projekte.Plattenliste_Materialien.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Projekte.Plattenliste_Positionen.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Projekte.Rapport_Positionen.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Stammdaten.Material_IdsEinheiten.lMaterialIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Stammdaten.QualitaetspruefungWareneingang.lMaterialStammIndex` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |
| `Statistik.ProtokollLagerbewegungen.StammIndexMaterial` | `Stammdaten.Material.StammIndex` | 0 | 0 | – |  |

### Tabellen

Je Modul die Tabellen mit Daten (Zeilen, Spalten, Primärschlüssel), danach die leeren.

#### Adressen

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Ansprechpartner | 91 | 31 | StammIndex |
| Kunden | 2.307 | 137 | StammIndex |
| Lieferanten_Eigenschaften | 3 | 5 | gLieferantID, sSchluessel |
| LogAdrAction | 13.878 | 11 | gID |
| LogDBAction | 93 | 5 | – |
| Properties | 4.550 | 34 | KundenIndex, sPropSet |
| PropertySets | 11 | 61 | sPropSet |
| Termine | 14 | 26 | gID |
| Termine_Kategorien | 4 | 3 | sKategorie |
| UserDefinedAdrTypes | 1 | 20 | – |
| Versionskontrolle | 1 | 4 | – |
| WeitereEmailAdressen | 10 | 6 | cID |

Leer: Adress_Container, Adress_Container_Elemente, Adressbeziehungen, IdsEinstellungen, IdsLogins, Kunden_BlacklistGespraechspartnervorschlaege, Kunden_Portalzugang, Kunden_Portalzugang_Bucharten, Lieferanten, Nachrichten, Sperrungen, Suchbaum, SuchbaumZuordnung, Termine_Erinnerungen, Termine_Mitarbeiter, Zugriff

#### Arbeitspakete

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| AP | 12.936 | 35 | APInfoIndex, uUniqueAPId |
| APAngPos | 10.945 | 23 | APInfoIndex, uUniqueAPId, uUniquePosId |
| APAufPos | 14.996 | 13 | APInfoIndex, uUniqueAPId, uUniquePosId |
| APInfo | 860 | 8 | – |
| HistorieIstStandMeldung | 5.393 | 5 | cMeldung |
| HistorieIstStandMeldung_Massen | 95.585 | 9 | – |
| LogDBAction | 83 | 5 | – |
| Versionskontrolle | 1 | 4 | – |

Leer: APAngPos_AufPosVorgaben, Sperrungen, Zugriff

#### Betriebsdaten

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Bankkonten | 3 | 14 | gID |
| Basiszinssaetze | 12 | 4 | – |
| Betriebsdaten | 360 | 4 | sSchluessel |
| Betriebsdaten_Memo | 93 | 4 | sSchluessel |
| Dialogeinstellungen | 1 | 5 | gID |
| Feiertage | 12 | 10 | gID |
| Feiertagsgruppen | 1 | 4 | gID |
| Feiertagsgruppen_Zuordnung | 12 | 2 | gFeiertagID, gFeiertagsgruppeID |
| Hauptkostenstellen | 2 | 5 | cID |
| Hauptkostenstellen_Eigenschaften | 222 | 4 | lHKSID, sSchluessel |
| Identities | 47 | 8 | gID |
| Kostenstellen_Gruppen | 2 | 5 | – |
| LogBetriebsdatenAction | 4.013 | 9 | – |
| LogDBAction | 92 | 5 | – |
| SMBUser | 18 | 9 | sUserDomainName, sSID |
| Staaten | 197 | 7 | sIsoCode |
| Umsatzsteuersaetze | 10 | 3 | – |
| UserManagement_AccessRights | 294 | 7 | gIdentityID, nDomain, nRight |
| Versionskontrolle | 1 | 4 | – |

Leer: Buchungsschluessel, Fibukontenplan, FremdBankkonten, Gewerke, Sperrungen, TagesPreise_Metalle, UserManagement_ReportRights

#### DatanormOtf

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Datanorm | 113.745 | 19 | – |
| Datanorm_AB | 65.761 | 13 | – |
| DatPreis | 5.345 | 31 | – |
| Lieferanten | 7 | 3 | gVerzeichnisID, gAdressenDBID, lAdrStammIndex |
| LogDBAction | 3 | 5 | – |
| Versionskontrolle | 1 | 4 | – |
| Verzeichnisse | 7 | 5 | gVerzeichnisID |

Leer: Datasets, Einstellungen, Rabattgruppen, Warengruppen

#### DBErweiterung

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Abschlagsrechnung | 1 | 1 | gBuchID |
| Abschlagsrechnung_Schema | 1 | 13 | sFeldname |
| Angebot | 1 | 2 | gBuchID |
| Angebot_Schema | 2 | 13 | – |
| Aufmaß_Schema | 1 | 13 | – |
| Kunden | 1 | 2 | StammIndex |
| Kunden_Schema | 2 | 13 | – |
| Leistungstext_Schema | 1 | 13 | – |
| LogDBAction | 49 | 5 | – |
| LohnEmpfaenger | 3 | 1 | – |
| LohnEmpfaenger_Schema | 1 | 13 | – |
| Material_Schema | 1 | 13 | – |
| Nachtragsangebot_Schema | 1 | 13 | – |
| Projekt_Schema | 1 | 13 | – |
| Rechnung | 1 | 2 | gBuchID |
| Rechnung_Schema | 2 | 13 | – |
| Text_Schema | 1 | 13 | – |
| Versionskontrolle | 1 | 4 | – |

Leer: Aufmaß, Leistungstext, Material, Nachtragsangebot, Projekt, Text

#### Einstellungen

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Einstellungen | 57.718 | 11 | gID |
| LogDBAction | 16 | 5 | – |
| Versionskontrolle | 1 | 4 | – |

Leer: Profile

#### Mitschreibung

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Arbeitszeitkonto_Tagessummen | 67.363 | 13 | gID |
| Buchungsregeln | 9 | 26 | gID |
| Buchungsregeln_Mitarbeiter | 33 | 4 | gID |
| Buchungsregeln_Zeiten | 9 | 15 | gID |
| LogDBAction | 85 | 5 | – |
| LogMSAction | 580.141 | 13 | – |
| LohnJournal | 1.482 | 71 | cID |
| Materialmitschreibung | 679 | 37 | aw |
| MMS removal Log | 19 | 3 | – |
| MobileAnfrageFormular | 106 | 4 | gID |
| MobileAnfrageUmkreissuche | 52 | 6 | gID |
| MobileFormularBeziehung | 111 | 4 | gID |
| SMS removal Log | 378.546 | 4 | – |
| Stundenmitschreibung | 101.256 | 87 | ELIndex |
| StundenmitschreibungUnverarbeitet | 86.242 | 48 | gID |
| Urlaubszeitkonto | 8.252 | 11 | gID |
| Versionskontrolle | 1 | 4 | – |
| Vorbelegungsregeln | 1 | 27 | gID |

Leer: Arbeitszeitkonten, DigiJournal, Fahrtzonen, FahrtzonenZuordnungen, Kostenschätzung, LeistungsSchluessel, LohnExportJournal, Lohnarten, LohnexportProfile, LohnexportVorgaenge, Mitarbeiterortungen, SMSEL LeistungsSchluessel, SMSEL_Zuschlaege, Sperrungen, StundenZumNachweis, Zugriff, Zuschläge

#### MobileLog

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| LogDBAction | 58 | 5 | – |
| Versionskontrolle | 1 | 4 | – |

Leer: Aktivitaeten, Synchronisationen

#### Personal

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Berufe | 6 | 3 | sBerufsKZ |
| LogDBAction | 86 | 5 | – |
| LogPersAction | 662 | 9 | – |
| LohnEmpfaenger | 83 | 70 | StammIndex |
| MandantenMitarbeiterIDs | 40 | 7 | gID |
| MobileLizenzenZuweisung | 16 | 5 | lMitarbeiterIndex, lLizenz |
| MobileUnit_Mandantenzuordnung | 20 | 9 | – |
| MobileUnit_MitarbeiterZuteilung | 666 | 7 | cID |
| MobileUnits | 20 | 25 | cID |
| Versionskontrolle | 1 | 4 | – |
| Zugriff | 2 | 4 | – |

Leer: GehaltsEmpfaenger, LizenzenZuweisung, Sperrungen

#### Positionen

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| AngPos | 125.840 | 94 | PrjIndex, gBuchID, Buchart, uUniquePosId, lCounter |
| AngPos_Arbeitsanweisung | 1 | 9 | PrjIndex, gBuchID, Buchart, uUniquePosId, lCounter |
| AngPos_Fremd | 2 | 23 | PrjIndex, gBuchID, Buchart, uUniquePosId, lCounter |
| AngPos_Lohn | 56.523 | 30 | PrjIndex, gBuchID, Buchart, uUniquePosId, lCounter |
| AngPos_Material | 81.268 | 42 | PrjIndex, gBuchID, Buchart, uUniquePosId, lCounter |
| AngPos_Text | 99.096 | 11 | PrjIndex, gBuchID, Buchart, uUniquePosId, lCounter |
| AufPos | 21.753 | 24 | PrjIndex, gBuchID, uUniquePosId, lCounter |
| AufPos_Massketten | 101.442 | 25 | PrjIndex, gBuchID, uUniquePosId, cID |
| Bestellwesen_Positionen | 14 | 31 | gID |
| LogDBAction | 93 | 5 | – |
| Massketten_Herkunft | 4 | 5 | gID |
| Versionskontrolle | 1 | 4 | – |

Leer: AktionsIDs, AngPos_AfMEL, AngPos_Fenster, AngPos_RSV, AngPos_SoKo, AngPos_Tool, AufmassAbschnitt, DigiArbeitsplaene, DigiAuftraege, Sperrungen, Zugriff

#### Projekte

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Abschlagsrechnung | 472 | 45 | gBuchID |
| Abzüge | 304 | 9 | gBuchID, nAbzug |
| Angebot | 2.827 | 8 | gBuchID |
| Aufmaß | 1.599 | 7 | gBuchID |
| Auftragsbestätigung | 37 | 3 | gBuchID |
| Auftragssteuerung | 26 | 3 | gBuchID |
| Bestellung | 11 | 10 | gBuchID |
| Bestellwesen | 2 | 23 | gID |
| Blankett | 20 | 5 | gBuchID |
| Briefe | 1.575 | 20 | gID |
| Briefe Historie | 6.752 | 9 | – |
| Bücher | 8.110 | 78 | gID, Buchart |
| Bücher Historie | 39.058 | 9 | cID |
| Bücher Kalkulation | 6.509 | 47 | gBuchID, Buchart |
| DBKennung | 1 | 3 | – |
| Gutschrift | 19 | 16 | gBuchID |
| Historie_Projektabschluss | 30 | 5 | – |
| Kalkulation | 31 | 4 | gBuchID |
| Kontobewegung | 2.861 | 35 | cID |
| Lieferschein | 6 | 5 | gBuchID |
| LogDBAction | 120 | 5 | – |
| LogPrjAction | 41.987 | 13 | – |
| Mahnung | 2 | 29 | gBuchID |
| Medienkatalog | 4 | 11 | gID |
| Medienkatalog_Historie | 6 | 7 | gID |
| Medienkatalog_Position | 4 | 16 | gID |
| Medienkatalog_Position_Medien | 4 | 10 | gID |
| MitarbeiterEinteilung | 1.780 | 7 | cID |
| Nachtragsangebot | 163 | 4 | gBuchID |
| Plaene | 2 | 20 | gID |
| Projekt Info | 4.571 | 46 | lProjektIndex |
| Projekte | 4.589 | 102 | ProjektIndex |
| Projekte_Mitarbeiterstatus | 140 | 9 | lProjektIndex, lMitarbeiterIndex |
| Projekte_MobileHerkuenfte | 259 | 5 | gID |
| Rechnung | 2.889 | 68 | gBuchID |
| RessourcenEinteilung | 5.956 | 12 | cItemId |
| RessourcenProjekte | 179 | 4 | lProjektIndex |
| Stornorechnung | 8 | 7 | gBuchID |
| Versionskontrolle | 1 | 4 | – |
| Zugriff | 2 | 4 | sTabelle |
| ZuordnungKTOBewegung | 2.845 | 18 | cID |

Leer: AbZuzuege, Anlagen, AnlagenInfos, Anzahlungen, Aufwandsliste, Belegnummern, BeteiligungsZuordnungen, Beteiligungsverfahren, BevorzugterProjektLieferant, Checkliste, DatevFibuReplikation_Buchungen, DatevFibuReplikation_Vorlaeufe, DokumentenManagement, DokumentenManagement_Belegdaten, DokumentenManagement_Gutschriften, DokumentenManagement_Gutschriftverrechnungen, DokumentenManagement_Projekte, DokumentenManagement_Revision, DokumentenManagement_Stempel, Dokumentenmanagement_Splits, EdifactBelege, EdifactBelege_Adressen, EdifactBelege_Gutschriftanforderungen, EdifactBelege_Positionen, Eingangsbelege, Eingangsbelege_Kontierung, Fibu Kostenstellen Projekte, Fibu Übergabeprotokoll, Holzliste, IdsArchiv, IdsArchiv_Positionen, IdsArchiv_Positionen_Aktionen, Kassen, KassenFremdbelegNummernkreise, KassenTagesabschluesse, KassenTagesabschluesse_UStSummen, Kassenbewegungen, Kassenjournal, Kassenvorgang, Kontoauszug, Kuerzungen, Leistungsstand, MHWAbwesenheitsartZuordnung, Materialanforderungen, Medienkatalog_Position_Gefaehrdung, Medienkatalog_Position_Referenzen, Nachkalkulation, Objektpreis, Plaene_Markierungen, Plaene_Markierungen_Medien, Plattenliste, Plattenliste_Bauteile, Plattenliste_Materialien, Plattenliste_Positionen, ProjektAttachements, Projektbeziehungen, Projekte_Gewerke, Projekte_Verrechnungssaetze, Projekte_Zugriffsrechte, Properties, PropertySets, Rapport, Rapport_Positionen, Sicherheitseinbehalte, Sperrungen, StandDerAbrechnung, Wartungsauftraege, Wartungsschemata, Wartungstermine, Zahlungsplan, Zeitvorgabe, Zwischenkalkulation

#### Ressourcen

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Bewegungshistorie | 1.708 | 16 | gID |
| LogDBAction | 60 | 5 | – |
| LogRessourceAction | 2.261 | 7 | – |
| Ressourcen | 260 | 44 | gID |
| Ressourcen_Aktionen | 1.539 | 15 | gID |
| Ressourcen_Zaehlerstaende | 2 | 11 | gID |
| Ressourcenklassen | 16 | 8 | gID |
| Ressourcenklassen_Wartungsterminvorlagen | 8 | 2 | – |
| Termine | 305 | 17 | gID |
| Versionskontrolle | 1 | 4 | – |
| Wartungsterminvorlagen | 2 | 3 | gID |

Leer: FAQ, Fahrzeuge, Ressourcen_Reservierungen, Sets, Sets_Positionen, Suchbaum, SuchbaumZuordnung

#### Sperrungen

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Versionskontrolle | 1 | 4 | – |

Leer: Sperrungen

#### Stammdaten

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| AlternativeMaterialien | 32.100 | 12 | gID |
| Floskeltexte | 63 | 31 | StammIndex |
| KatalogVariablen | 10.956 | 7 | gID |
| Leistungstexte | 3.226 | 113 | StammIndex |
| LMaterial | 525 | 149 | gID |
| LMaterialIndex | 2.319 | 18 | LeistungsIndex, nMat |
| LogDBAction | 118 | 5 | – |
| LogStammAction | 471 | 8 | – |
| LohnInfo | 2.331 | 17 | LeistungsIndex, nPerson |
| Material | 182.993 | 145 | StammIndex |
| Material_Preishistorie | 195.962 | 13 | gID |
| MatLieferInfo_LIdx | 432 | 32 | LeistungsIndex, nMat, nLieferant |
| MatLieferInfo_MIdx | 183.030 | 32 | MaterialIndex, nLieferant |
| Sets | 776 | 14 | gID |
| Sets_Positionen | 3.752 | 10 | gID |
| Sets_Unterpositionen | 125 | 12 | gID |
| StandardArbeitspakete | 2 | 28 | gID |
| Suchbaum | 6.339 | 22 | gID |
| SuchbaumZuordnung | 214.483 | 9 | gID |
| Versionskontrolle | 1 | 4 | – |
| Verzeichnisse | 5 | 5 | gID |
| Zugriff | 4 | 4 | sTabelle |

Leer: AdrPreise, Akkordlohn, Bauteilkalkulation, Formeln, FremdInfo, Gefaehrdungshinweise, Gefaehrdungshinweise_Referenzen, Geraete, Inventurpositionen, Inventurvorgang, Jumbo, LWLayouts, Lagerplaetze, Lagerplaetze_Lagerbestand, Material_IdsEinheiten, Messwerte, MsdArbeitspakete, MsdEigenschaften, MsdLeistungen, MsdLeistungen_Systeme, MsdSets, MsdSets_Leistungen, MsdSets_Leistungen_Material, MsdSuchbaum, MsdSysteme, QualitaetspruefungWareneingang, RSVInfo, SQLFilter, SerienNr, SerienNrKreis, SerienNrVerwendung, SoKoInfo, Sperrungen, Systeme, SystemeZuordnung, ToolInfo

#### Statistik

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Historie Bücher | 1.536 | 7 | – |
| Historie Preise | 2.346 | 12 | – |
| Leistung | 12.986 | 20 | – |
| Log Verdichtung | 263 | 7 | – |
| LogDBAction | 87 | 5 | – |
| Material | 12.505 | 20 | – |
| Personal | 1.810 | 20 | – |
| Projektkosten verdichtet | 10.789 | 116 | – |
| Projektstunden verdichtet | 2.234 | 5 | – |
| Versionskontrolle | 1 | 4 | – |

Leer: Projekt_MABeteiligung, ProtokollLagerbewegungen, Sperrungen, Zugriff

#### Telefonie

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| Anrufe | 2.445 | 16 | lIndex |
| LogDBAction | 85 | 5 | – |
| MSN | 2.867 | 8 | sMSN |
| MSN intern | 3 | 3 | sMSN |
| Versionskontrolle | 1 | 4 | – |

Leer: AnrufeUnbekannterMSN, Sperrungen, Zugriff

#### Workflow

| Tabelle | Zeilen | Spalten | Schlüssel |
|---|--:|--:|---|
| AttachmentFolders | 31 | 3 | – |
| DefEventTypes | 10 | 3 | eEventType |
| DefRefSubtypes | 12 | 3 | eRefType, eRefSubtype |
| DefRefTypes | 10 | 2 | eRefType |
| DefResultTypes | 7 | 2 | – |
| DefTaskTypes | 18 | 2 | eTaskType |
| Entities | 10 | 6 | cID |
| LogDBAction | 85 | 5 | – |
| Notes | 35 | 3 | cID |
| Relations_PrjAdr | 4.591 | 5 | cID |
| Tasks | 9 | 24 | cID |
| Versionskontrolle | 1 | 4 | – |
| WorkflowEvents | 61 | 15 | cID |

Leer: Calls, EventHandler, Sperrungen

<!-- datenmodell:end -->
