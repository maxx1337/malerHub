# 0010 WinWorker nur lesend über Sync-Dienst

**Status:** angenommen (2026-12-13), Umsetzung in Strang 6

**Kontext:** WinWorker hat keine offizielle API; die Daten liegen in SQL Server im Büro.

**Entscheidung:** Separater Sync-Dienst im Büro (`packages/sync-winworker`) liest mit einem Read-only-DB-Benutzer Stammdaten und schiebt sie per HTTPS (nur ausgehend, API-Key pro Mandant) an eine Import-API, die nur in Staging-Tabellen schreibt (Validierung mit Zod). Niemals in WinWorker schreiben. Keine eingehenden Ports im Büro.

**Folgen:** Tabellennamen erst nach Termin am 16.12.2026 bekannt; bis dahin Mock-Daten.
