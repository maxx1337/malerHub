# @malerhub/sync-winworker

Sync-Dienst, der im Büro läuft. Liest Stammdaten (Kunden, Baustellen, Mitarbeitende, Material)
**nur lesend** aus der WinWorker-SQL-Server-Datenbank und schiebt sie per HTTPS an die Import-API
der App. Nur ausgehende Verbindungen, keine offenen Ports im Büro. Entscheidungen: ADR 0010, 0013.

## Ablauf eines Laufs

1. Pro Entität eine feste SELECT-Abfrage (`src/source/queries.ts`), Spalten per Alias auf feste Namen.
2. Mapping und Prüfung gegen den Import-Vertrag (`@malerhub/shared/winworker-import`, Zod).
   Ungültige/doppelte Zeilen werden verworfen; geloggt werden nur Position und Feldnamen.
3. Vollständiger Schnappschuss pro Entität in Blöcken (max. 500 Zeilen) an `POST /api/import/winworker/v1`,
   `Authorization: Bearer <API-Key>`, `Idempotency-Key: <runId>:<entität>:<block>`.
   Wiederholung bei Netzwerkfehlern, 408/425/429/5xx (mit `Retry-After`), kein Folgen von Umleitungen.
4. **Schutz vor Massendeaktivierung:** Eine Entität wird nicht gesendet, wenn 0 Zeilen gelesen wurden
   oder mehr als 10 % ungültig sind.

## Niemals schreiben – vier Schichten

1. DB-Benutzer nur mit Leserechten und `DENY` auf alles Schreibende: [`sql/readonly-login.sql`](sql/readonly-login.sql).
2. Beim Start Prüfung der eigenen Rechte (`sys.fn_my_permissions`); bei mehr als Lese-/Ansichtsrechten bricht der Dienst ab.
3. Verbindung mit `ApplicationIntent=ReadOnly`, verschlüsselt, eine Verbindung.
4. Jede Abfrage wird geprüft: nur `SELECT`/`WITH`, kein `;`, keine Kommentare, keine schreibenden Schlüsselwörter.

## Konfiguration

Umgebungsvariablen (geprüft in `packages/shared/src/env.ts`, Beispiel in `.env.example`):
`WINWORKER_SOURCE` (`mock`|`mssql`), `WINWORKER_SQL_*`, `MALERHUB_IMPORT_URL`, `MALERHUB_IMPORT_API_KEY`,
`SYNC_INTERVAL_MINUTES` (Standard 30).

```sh
pnpm --filter @malerhub/sync-winworker start --dry-run   # lesen + prüfen, nichts senden
pnpm --filter @malerhub/sync-winworker start --once      # ein Lauf (z. B. Windows-Aufgabenplanung)
pnpm --filter @malerhub/sync-winworker start             # Dauerbetrieb
```

## Offen (TODO)

- **16.12.2026:** WinWorker-Tabellen/-Spalten klären und `TODO_…` in `src/source/queries.ts` ersetzen.
  Solange Platzhalter drin sind, verweigert der Dienst die echte DB (nur `mock`).
- Import-API in `apps/web` (API-Key pro Mandant, Staging-Tabellen, Rate Limit) – nach Strang 2 (Auth).
- Auslieferung im Büro (Windows-Dienst bzw. Aufgabenplanung, ggf. als Einzeldatei) – nach dem Termin.
- Test gegen echten SQL Server (CI-Service-Container), sobald die Abfragen feststehen.
