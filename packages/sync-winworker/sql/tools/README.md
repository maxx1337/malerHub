# WinWorker-Testwerkzeuge

Hilfsskripte für die Analyse der WinWorker-Datenbanken und die anonymisierte Testkopie
(Hintergrund: [docs/winworker-analyse.md](../../../../docs/winworker-analyse.md)). Nur für lokale Testserver.

Voraussetzungen: Docker Desktop, `pnpm install`. Die DDL-Exporte (DBeaver, eine Datei pro DB) liegen lokal in
`packages/sync-winworker/sql/winworker_database_ddl/` und sind per `.gitignore` ausgeschlossen.

| Datei | Zweck |
|---|---|
| `testserver.ps1` | Docker-Testserver `winworker-test` (Azure SQL Edge, Port 14340) mit Ordnern `backup` und `stand` anlegen/starten, `-Recreate` legt den Container neu an (DBs bleiben), `-Remove` löscht Container und Volume |
| `rules.mjs` | Regeln: welche Spalte wie anonymisiert wird |
| `anonymize-template.sql` | Vorlage für `../anonymisieren-testkopie.sql` |
| `build-anonymize.mjs` | baut `../anonymisieren-testkopie.sql` aus Vorlage, Regeln und DDL |
| `test-anonymize.mjs` | Ende-zu-Ende-Test: Schema aus DDL, erfundene Daten, Anonymisieren, Scan aller Textspalten |
| `ddl.mjs`, `seed.mjs`, `mssql-run.mjs` | DDL lesen, Testdaten erzeugen, SQL-Dateien ausführen |
| `beziehungen.mjs` | von Hand gepflegte Liste: welche Spalte auf welche Tabelle zeigt |
| `datenmodell.mjs` | prüft die Beziehungen gegen die Daten und schreibt den erzeugten Teil von [docs/winworker-datenmodell.md](../../../../docs/winworker-datenmodell.md) (nur Lese-Login) |

## Ablauf mit echten Backups

1. `pwsh packages/sync-winworker/sql/tools/testserver.ps1` (Root: `%USERPROFILE%\malerhub-winworker-test`,
   außerhalb von Repo und Cloud-Ordnern).
2. `*.dat`-Backups nach `%USERPROFILE%\malerhub-winworker-test\backup` kopieren.
3. Als `sa` (Passwort in `sa-passwort.txt`) `../testserver-backups-einspielen.sql` ausführen: erst `@apply = 0`, dann `1`.
4. Sofort `../anonymisieren-testkopie.sql` ausführen (`@apply = 1`, `@bestaetigung`), danach den Prüfteil.
5. `../testserver-stand-sichern.sql` mit `@bezeichnung = N'anonymisiert'` (Sicherung nach `...\stand`).
   Zurück auf den Stand: `../testserver-stand-zuruecksetzen.sql` (`@stand` leer = neuester).
6. `../readonly-alle-dbs.sql` für den Lese-Login. Danach erst greift die Entwicklung (auch Claude) per SQL zu.

Ein vorhandener Container ohne `/stand` (vor 2026-12-16 angelegt): einmal `testserver.ps1 -Recreate`.

## Regeln ändern

```sh
cd packages/sync-winworker/sql/tools
node build-anonymize.mjs ../winworker_database_ddl
# leerer Test-Container (NICHT winworker-test, der Test löscht alle WinWorker-DBs):
docker run -d --name mh-anon-test -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD=<pw> -p 127.0.0.1:14339:1433 mcr.microsoft.com/azure-sql-edge
MSSQL_PORT=14339 MSSQL_PASSWORD=<pw> ANON_TEST_SERVER=<@@SERVERNAME> node test-anonymize.mjs ../winworker_database_ddl
```

Der Test bricht ab, wenn der Server `winworker-test` heißt oder dort WinWorker-Backups eingespielt wurden.
