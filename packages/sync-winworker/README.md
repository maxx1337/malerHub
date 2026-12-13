# @malerhub/sync-winworker

Sync-Dienst, der im Büro läuft (Strang 6, noch nicht gebaut).

- Liest **nur lesend** Stammdaten aus der WinWorker-SQL-Server-Datenbank.
- Schiebt sie per HTTPS (nur ausgehend, API-Key pro Mandant) an die Import-API.
- **Niemals in die WinWorker-Datenbank schreiben.** Read-only-DB-Benutzer verwenden.
- Tabellennamen sind noch unbekannt (Termin 16.12.2026) → zunächst Mock-Daten, TODOs.
