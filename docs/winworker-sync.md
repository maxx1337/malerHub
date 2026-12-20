# WinWorker-Sync einrichten

Anleitung für Entwicklung, Testserver und den Betrieb im Büro. Hintergrund und Entscheidungen:
[ADR 0010](adr/0010-winworker-readonly.md) (nur lesend), [ADR 0013](adr/0013-winworker-sync-vertrag.md) (Vertrag),
[ADR 0016](adr/0016-import-api.md) (Import-API), [ADR 0024](adr/0024-stammdaten-uebernahme.md) (Übernahme).
Technische Details des Dienstes: [packages/sync-winworker/README.md](../packages/sync-winworker/README.md),
Feldzuordnung: [winworker-analyse.md](winworker-analyse.md).

## Überblick

```
Büro                                    Cloud (MalerHub)
WinWorker-SQL-Server                    Import-API  POST /api/import/winworker/v1
   │  nur SELECT, Login mit DENY            │  API-Schlüssel je Betrieb
   ▼                                        ▼
Sync-Dienst ── HTTPS, nur ausgehend ──▶ Staging (import_runs, import_staging_rows)
                                            │  Job winworker-apply (alle 15 min + nach jedem Import)
                                            ▼
                                        customers, sites (Baustellen in der App)
```

- Jeder Lauf schickt je Entität (Kunden, Baustellen, Mitarbeitende, Material) einen **vollständigen Schnappschuss**.
  Was fehlt, gilt als gelöscht: Baustellen werden inaktiv, Kunden gelöscht.
- **Seit Vertrag v1.1** kommen vier optionale Entitäten dazu: Einteilung (`assignments`), Ansprechpartner (`siteContacts`),
  Leistungen (`siteItems`) und Material je Baustelle (`siteMaterials`). Auch sie sind Schnappschüsse (leer ist gültig).
- Übernommen werden Kunden, Baustellen, Mitarbeitende und die vier neuen Entitäten (ADR 0032). Das Material aus
  `materials` (Artikelstamm) liegt weiter nur im Staging.
- Schutz vor Massendeaktivierung: Der Dienst sendet nichts, wenn 0 Zeilen gelesen wurden oder mehr als 10 %
  ungültig sind. Die App hält einen Stand zurück (`held`), der kleiner als die Hälfte des letzten ist
  (ab 10 Einträgen); ein Admin entscheidet unter **Verwaltung → WinWorker-Importe**.

### Ausrollen des Vertrags v1.1 (Reihenfolge)

1. **Zuerst die App** (Migrationen 0048/0049, neue Version). Sie nimmt die neuen Entitäten an; ohne sie lehnt sie sie mit
   `400 invalid_batch` ab.
2. **Dann den Sync-Dienst im Büro aktualisieren.** Ein neuer Sync-Dienst gegen eine noch alte App überspringt die vier
   neuen Entitäten mit Warnung („App noch nicht aktualisiert?“), die vier bisherigen laufen weiter.
3. Ein **alter Sync-Dienst gegen die neue App** funktioniert unverändert: er sendet die vier neuen Entitäten nicht,
   die App behält deren bisherigen Stand (kein Löschen).
4. Danach in der App: Team, WinWorker-Mitarbeiter zuordnen (Admin/Büro). Erst dann sehen Mitarbeitende „Meine Baustellen“.

Der Lese-Login braucht keine neuen Rechte (`db_datareader` in allen genutzten DBs; der Start-Check prüft
`Projekte`, `Adressen`, `Personal`, `Positionen` und `Stammdaten` bereits). Neue Abfragen lesen keine Preise.

## 1. Lokal mit Mock-Daten (Entwicklung)

Kein SQL Server nötig. Die Mock-Quelle liefert erfundene Daten, dieselben wie die Demo-Daten
(`packages/shared/src/demo-data.ts`).

```bash
pnpm dev --sync          # DB + App + Sync alle 5 Minuten, Hintergrund-Jobs an
pnpm dev --demo --sync   # zusätzlich Demo-Daten zum Durchklicken
```

Oder zu einem laufenden `pnpm dev` ein einzelner Lauf in einem zweiten Terminal:

```bash
pnpm dev:sync            # ein Lauf
pnpm dev:sync --watch    # Dauerbetrieb, alle 5 Minuten
```

Was dabei passiert:

1. Für den Betrieb `muster-maler` wird ein frischer Import-Schlüssel „Dev-Sync (lokal)“ angelegt, frühere
   Dev-Schlüssel werden widerrufen. Der Schlüssel geht nur per Umgebung an den Dienst, nie auf die Konsole.
2. Der Dienst läuft mit `WINWORKER_SOURCE=mock` gegen `http://localhost:3000`.
3. Die Übernahme in Kunden/Baustellen macht der Job `winworker-apply`. Jobs laufen in der Entwicklung nur
   mit `pnpm dev --sync` (setzt `JOBS_ENABLED=true`) oder `JOBS_ENABLED=true pnpm dev`. Mit `pnpm dev:sync`
   allein landet der Stand nur im Staging.

Ergebnis ansehen: als Admin **Verwaltung → WinWorker-Importe** (Stand und Zeitpunkt der Übernahme),
als Büro **Baustellen**. Einladungslinks für die Testkonten: [README](../README.md#lokal-starten).

Hinweis: Die Seed-Baustellen `2026-041`/`2026-042` und die Seed-Kunden sind nicht im Mock-Stand und werden
nach dem ersten Mock-Lauf inaktiv bzw. gelöscht. Das ist das normale Verhalten bei einem vollständigen Schnappschuss.

Nur lesen und prüfen, ohne zu senden:

```bash
pnpm --filter @malerhub/sync-winworker start --dry-run
```

## 2. Gegen eine Testkopie der WinWorker-DB

Nie gegen den Live-Server entwickeln. Ablauf mit echten Backups auf einem eigenen Docker-Testserver:
[`sql/tools/README.md`](../packages/sync-winworker/sql/tools/README.md).

1. Testserver anlegen: `sql/tools/testserver.ps1`.
2. Backups einspielen: `sql/testserver-backups-einspielen.sql`, danach **sofort**
   `sql/anonymisieren-testkopie.sql` (ersetzt Namen, Adressen, Telefon, Mail durch Pseudonyme).
3. Stand sichern bzw. zurücksetzen: `sql/testserver-stand-sichern.sql`, `sql/testserver-stand-zuruecksetzen.sql`.
4. Lese-Login anlegen wie im Büro (Abschnitt 3, Schritt 1).
5. `packages/sync-winworker/.env` (nicht einchecken):

   ```bash
   WINWORKER_SOURCE=mssql
   WINWORKER_SQL_SERVER=localhost
   WINWORKER_SQL_PORT=1433
   WINWORKER_SQL_DATABASE=WinWorker_Projekte_Standard
   WINWORKER_SQL_USER=malerhub_reader
   WINWORKER_SQL_PASSWORD=…
   WINWORKER_SQL_TRUST_SERVER_CERT=true   # nur Testserver mit selbst signiertem Zertifikat
   ```

6. Probelauf: `pnpm --filter @malerhub/sync-winworker start --dry-run`. Zeigt je Entität gültige und verworfene
   Zeilen (nur Position und Feldnamen, nie Inhalte).
7. Gegen die lokale App senden: `pnpm dev:sync` nutzt immer die Mock-Quelle. Für die Testkopie stattdessen einen
   Schlüssel anlegen und den Dienst direkt starten:

   ```bash
   MIGRATION_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54329/postgres pnpm db:import-key --tenant muster-maler --create "Testkopie"
   ```

   Den ausgegebenen Schlüssel als `MALERHUB_IMPORT_API_KEY` in die `.env` eintragen,
   `MALERHUB_IMPORT_URL=http://localhost:3000`, dann `pnpm --filter @malerhub/sync-winworker start --once`.
   Die Testkopie ist anonymisiert, trotzdem nur lokal verwenden, nie in CI oder Fremddienste.

## 3. Im Büro (Produktion)

Voraussetzungen: Rechner im Büro mit Netzwerkzugriff auf den WinWorker-SQL-Server und ausgehendem HTTPS zur App,
Node ≥ 22. Keine eingehenden Ports nötig.

1. **Lese-Login anlegen** (IT/Admin des SQL-Servers, in SSMS, vorher mit WinWorker-Support klären):
   - `sql/readonly-login.sql`: Login `malerhub_reader` mit `DENY` auf alles Schreibende.
   - `sql/readonly-alle-dbs.sql`: Leserechte in allen WinWorker-DBs des Mandanten (`WinWorker_<Modul>_<Mandant>`).
   - `sql/readonly-geheimnisse-sperren.sql`: Spalten mit Passwörtern und Schlüsseln sperren.
   - Jeweils erst mit `@apply = 0` (nur anzeigen), dann mit `@apply = 1`.
2. **Import-Schlüssel anlegen** (Betreiber): in der Betreiber-Oberfläche unter dem Betrieb
   („Import-Schlüssel (WinWorker-Sync)“) oder auf dem Server mit
   `infra/scripts/tool.sh import-key --tenant <slug> --create "Büro-Server"`. Der Schlüssel wird nur einmal
   angezeigt; gespeichert ist nur der Hash. Nicht per Mail oder Chat weitergeben, direkt in die `.env` eintragen.
3. **Konfiguration** in `packages/sync-winworker/.env` auf dem Büro-Rechner:

   ```bash
   WINWORKER_SOURCE=mssql
   WINWORKER_SQL_SERVER=<server>          # oder mit WINWORKER_SQL_INSTANCE=<instanz>
   WINWORKER_SQL_DATABASE=WinWorker_Projekte_<Mandant>
   WINWORKER_SQL_USER=malerhub_reader
   WINWORKER_SQL_PASSWORD=<passwort>
   MALERHUB_IMPORT_URL=https://<adresse-der-app>
   MALERHUB_IMPORT_API_KEY=mh_imp_…
   SYNC_INTERVAL_MINUTES=30
   ```

   Alle Variablen: `.env.example` (Abschnitt Sync-Dienst), geprüft in `packages/shared/src/env.ts`.
   Beim Start prüft der Dienst seine eigenen Rechte und bricht bei mehr als Leserechten ab.
4. **Erster Lauf:** `--dry-run`, dann `--once`. Danach in der App als Admin unter **WinWorker-Importe** prüfen,
   ob Kunden und Baustellen übernommen wurden, und als Büro die Baustellenliste ansehen.
5. **Dauerbetrieb:** Windows-Aufgabenplanung mit `--once` (z. B. alle 30 Minuten) oder der Dienst ohne Schalter
   (läuft selbst alle `SYNC_INTERVAL_MINUTES`). Eine fertige Auslieferung als Windows-Dienst oder Einzeldatei
   gibt es noch nicht (offen, siehe Paket-README).

## 4. Prüfen und Fehlerbilder

| Beobachtung | Ursache und Vorgehen |
|---|---|
| Dienst bricht beim Start ab: Rechte | Login hat mehr als Leserechte. Rechte prüfen (`sys.fn_my_permissions`), Skripte aus Abschnitt 3 erneut anwenden. |
| `401` von der Import-API | Schlüssel falsch, widerrufen oder Betrieb gesperrt. Neuen Schlüssel anlegen. |
| Entität „übersprungen“ im Log | 0 Zeilen gelesen oder mehr als 10 % ungültig. Probelauf mit `--dry-run`, Feldnamen im Log ansehen. |
| „Zurückgehalten“ unter WinWorker-Importe | Neuer Stand ist viel kleiner. Im Büro klären (z. B. falscher Mandant, WinWorker-Fehler), dann freigeben oder verwerfen. Freigeben setzt fehlende Baustellen inaktiv. |
| Stand kommt an, Baustellen ändern sich nicht | Job `winworker-apply` läuft nicht (Entwicklung: `JOBS_ENABLED`), oder er scheitert: Alarm und Log siehe [operations.md](operations.md). |
| Schlüssel verloren oder Rechner getauscht | Alten Schlüssel widerrufen (`tool.sh import-key --tenant <slug> --revoke <präfix>` oder Betreiber-Oberfläche), neuen anlegen. |

Logs des Dienstes enthalten nie Datenwerte: SQL-Fehler nur mit Art und Nummer, ungültige Zeilen nur mit Position und Feldnamen.
