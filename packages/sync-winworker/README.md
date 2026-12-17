# @malerhub/sync-winworker

Einrichtung (lokal, Testserver, Büro): [docs/winworker-sync.md](../../docs/winworker-sync.md).

Sync-Dienst, der im Büro läuft. Liest Stammdaten (Kunden, Baustellen, Mitarbeitende, Material)
**nur lesend** aus der WinWorker-SQL-Server-Datenbank und schiebt sie per HTTPS an die Import-API
der App. Nur ausgehende Verbindungen, keine offenen Ports im Büro. Entscheidungen: ADR 0010, 0013.

## Ablauf eines Laufs

1. Pro Entität eine feste SELECT-Abfrage (`src/source/queries.ts`), Spalten per Alias auf feste Namen.
   WinWorker hat pro Modul eine DB (`WinWorker_<Modul>_<Mandant>`); gelesen wird aus Adressen, Projekte,
   Personal und Stammdaten des Mandanten aus `WINWORKER_SQL_DATABASE`. Feldzuordnung: `docs/winworker-analyse.md`.
2. Mapping und Prüfung gegen den Import-Vertrag (`@malerhub/shared/winworker-import`, Zod).
   Ungültige/doppelte Zeilen werden verworfen; geloggt werden nur Position und Feldnamen.
3. Vollständiger Schnappschuss pro Entität in Blöcken (max. 500 Zeilen) an `POST /api/import/winworker/v1`,
   `Authorization: Bearer <API-Key>`, `Idempotency-Key: <runId>:<entität>:<block>`.
   Wiederholung bei Netzwerkfehlern, 408/425/429/5xx (mit `Retry-After`), kein Folgen von Umleitungen.
4. **Schutz vor Massendeaktivierung:** Eine Entität wird nicht gesendet, wenn 0 Zeilen gelesen wurden
   oder mehr als 10 % ungültig sind.

## Niemals schreiben – vier Schichten

1. DB-Benutzer nur mit Leserechten und `DENY` auf alles Schreibende: [`sql/readonly-login.sql`](sql/readonly-login.sql).
2. Beim Start Prüfung der eigenen Rechte auf Datenbank- **und** Objektebene (`sys.fn_my_permissions`, `HAS_PERMS_BY_NAME`), in jeder genutzten Datenbank; bei mehr als Lese-/Ansichtsrechten bricht der Dienst ab.
3. Verbindung mit `ApplicationIntent=ReadOnly`, verschlüsselt, eine Verbindung.
4. Jede Abfrage wird geprüft: nur `SELECT`/`WITH`, kein `;`, keine Kommentare, keine schreibenden Schlüsselwörter.

## Konfiguration

Umgebungsvariablen oder Datei `packages/sync-winworker/.env` (geprüft in `packages/shared/src/env.ts`, Beispiel im Root-`.env.example`; leere Werte gelten als nicht gesetzt):
`WINWORKER_SOURCE` (`mock`|`mssql`), `WINWORKER_SQL_*`, `MALERHUB_IMPORT_URL`, `MALERHUB_IMPORT_API_KEY`,
`SYNC_INTERVAL_MINUTES` (Standard 30). Mock-Daten dürfen nur an `localhost` gesendet werden, sonst startet der Dienst nicht.
Die Mock-Quelle liefert dieselben Kunden, Baustellen und Mitarbeitenden wie die Demo-Daten (`@malerhub/shared/demo-data`).
Lokal mit Schlüssel und Jobs: `pnpm dev --sync` bzw. `pnpm dev:sync`.
`WINWORKER_SQL_DATABASE` muss eine WinWorker-DB sein, z. B. `WinWorker_Projekte_Standard`; daraus kommt der WinWorker-Mandant.
SQL-Fehler werden nur mit Art und Nummer geloggt, nie mit Text (kann Datenwerte enthalten).

```sh
pnpm --filter @malerhub/sync-winworker start --dry-run   # lesen + prüfen, nichts senden
pnpm --filter @malerhub/sync-winworker start --once      # ein Lauf (z. B. Windows-Aufgabenplanung)
pnpm --filter @malerhub/sync-winworker start             # Dauerbetrieb
```

## Offen (TODO)

- Abfragen stehen (2026-12-16, gegen anonymisierte Testkopie geprüft). Offen: Baustellenadresse, Menge beim
  Material, Prüfung der WinWorker-Version beim Start (`docs/winworker-analyse.md`, Abschnitte 7 und 8).
- Import-API: umgesetzt ([ADR 0016](../../docs/adr/0016-import-api.md)). Schlüssel: `pnpm db:import-key --tenant <slug> --create "Büro-Server"`.
  Offen: Freigabe von `held`-Läufen und Übernahme in Fachtabellen (mit den Modulen).
- Auslieferung im Büro (Windows-Dienst bzw. Aufgabenplanung, ggf. als Einzeldatei) – nach dem Termin.
- Test gegen echten SQL Server (CI-Service-Container), sobald die Abfragen feststehen.
