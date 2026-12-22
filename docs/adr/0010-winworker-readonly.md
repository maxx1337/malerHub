# 0010 WinWorker nur lesend über Sync-Dienst

**Status:** angenommen (2026-12-13)

**Kontext:** WinWorker hat keine offizielle API; die Daten liegen in SQL Server im Büro.

**Entscheidung:** Separater Sync-Dienst im Büro (`packages/sync-winworker`) liest mit einem Read-only-DB-Benutzer Stammdaten und schiebt sie per HTTPS (nur ausgehend, API-Key pro Mandant) an eine Import-API, die nur in Staging-Tabellen schreibt (Validierung mit Zod). Niemals in WinWorker schreiben. Keine eingehenden Ports im Büro.

**Folgen:** Die gelesenen Tabellen und Spalten stehen in [winworker-analyse.md](../winworker-analyse.md); ohne SQL Server liefert eine Mock-Quelle erfundene Daten.
