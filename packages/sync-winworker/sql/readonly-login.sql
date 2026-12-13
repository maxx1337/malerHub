-- MalerHub-Sync: Benutzer mit NUR Leserechten für die WinWorker-Datenbank.
-- Ausführen durch die IT/den Admin des Büro-SQL-Servers (z. B. in SSMS), nicht durch den Sync-Dienst.
-- Platzhalter <...> ersetzen. Passwort nie ins Repo, nur in die .env des Sync-Dienstes im Büro.
-- Vorher mit WinWorker-Support/IT klären, ob ein zusätzlicher Lese-Benutzer erlaubt ist.

USE [master];
CREATE LOGIN [malerhub_reader]
  WITH PASSWORD = N'<STARKES-PASSWORT>', CHECK_POLICY = ON, DEFAULT_DATABASE = [<WINWORKER-DB>];

USE [<WINWORKER-DB>];
CREATE USER [malerhub_reader] FOR LOGIN [malerhub_reader];

-- Bevorzugt: Leserecht nur auf die benötigten Tabellen (Namen nach dem Termin am 16.12.2026 eintragen).
-- GRANT SELECT ON [dbo].[<Tabelle>] TO [malerhub_reader];
-- Übergangsweise (alle Tabellen lesbar):
-- ALTER ROLE [db_datareader] ADD MEMBER [malerhub_reader];

-- Ausdrücklich alles Schreibende verbieten (wirkt auch, falls später Rollen falsch vergeben werden).
DENY INSERT, UPDATE, DELETE, EXECUTE, ALTER, CREATE TABLE, CREATE PROCEDURE, CREATE VIEW
  ON DATABASE::[<WINWORKER-DB>] TO [malerhub_reader];

-- Prüfen (als malerhub_reader angemeldet): darf nur CONNECT/SELECT/VIEW … liefern.
-- SELECT permission_name FROM sys.fn_my_permissions(NULL, 'DATABASE');
