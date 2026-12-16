-- MalerHub-Sync: vorhandenem Login NUR Leserechte auf alle WinWorker-Datenbanken eines Mandanten geben.
-- WinWorker legt pro Modul eine eigene DB an (WinWorker_<Modul>_<Mandant>), daher läuft das Skript
-- über alle passenden Datenbanken. Ausführen durch die IT/den Admin (SSMS, als sysadmin), nicht durch den Sync-Dienst.
--
-- Pro Datenbank:
--   * Benutzer zum Login anlegen (falls noch nicht vorhanden)
--   * Mitglied in db_datareader (SELECT auf alle Tabellen/Sichten)
--   * VIEW DEFINITION (Sichten/Prozeduren/Fremdschlüssel lesen, für die Schema-Analyse; nur lesend)
--   * DENY auf alles Schreibende/Ausführende (wirkt auch, falls später Rollen falsch vergeben werden)
--
-- Erst mit @apply = 0 laufen lassen (zeigt nur an), dann mit @apply = 1.
-- Wiederholbar: bereits vorhandene Benutzer/Rechte stören nicht.

USE [master];
SET NOCOUNT ON;

DECLARE @login   sysname       = N'malerHub-sync';
DECLARE @pattern nvarchar(200) = N'WinWorker[_]%[_]Standard';  -- vorerst nur der Mandant "Standard"
DECLARE @apply   bit           = 0;                            -- 0 = nur anzeigen, 1 = ausführen

IF SUSER_ID(@login) IS NULL
  THROW 50001, N'Login existiert nicht. Erst CREATE LOGIN (siehe readonly-login.sql).', 1;

-- DENY wirkt nicht für sysadmin. Dann abbrechen statt einen schreibfähigen Benutzer zu "härten".
IF IS_SRVROLEMEMBER(N'sysadmin', @login) = 1
  THROW 50002, N'Login ist sysadmin. Für den Sync nur einen Login ohne Serverrollen verwenden.', 1;

DECLARE @db sysname, @proc nvarchar(300);

-- Wird in jeder Datenbank über <db>.sys.sp_executesql ausgeführt.
DECLARE @sql nvarchar(max) = N'
-- EXEC (...) erlaubt nur Literale und Variablen, keine Funktionsaufrufe: QUOTENAME vorher in Variablen.
DECLARE @user sysname = (SELECT name FROM sys.database_principals WHERE sid = SUSER_SID(@login));
DECLARE @l nvarchar(300) = QUOTENAME(@login);
IF @user IS NULL
BEGIN
  SET @user = @login;
  EXEC (N''CREATE USER '' + @l + N'' FOR LOGIN '' + @l);
END;
DECLARE @u nvarchar(300) = QUOTENAME(@user);

-- Schreibende Rollen nicht stillschweigend entfernen, sondern melden.
IF EXISTS (
  SELECT 1 FROM sys.database_role_members AS m
  JOIN sys.database_principals AS r ON r.principal_id = m.role_principal_id
  WHERE m.member_principal_id = DATABASE_PRINCIPAL_ID(@user)
    AND r.name IN (N''db_owner'', N''db_datawriter'', N''db_ddladmin'', N''db_securityadmin'', N''db_accessadmin'')
)
  PRINT N''WARNUNG ['' + DB_NAME() + N'']: Benutzer ist Mitglied einer schreibenden Rolle. Bitte entfernen.'';

EXEC (N''ALTER ROLE [db_datareader] ADD MEMBER '' + @u);
EXEC (N''GRANT VIEW DEFINITION TO '' + @u);
-- Kein DENY CONTROL: das würde auch SELECT/CONNECT sperren. DENY ALTER deckt ALTER ANY … mit ab.
EXEC (N''DENY INSERT, UPDATE, DELETE, EXECUTE, ALTER, ''
    + N''CREATE TABLE, CREATE VIEW, CREATE PROCEDURE, CREATE FUNCTION, CREATE SCHEMA, CREATE TYPE, ''
    + N''CREATE SYNONYM TO '' + @u);

PRINT N''OK ['' + DB_NAME() + N'']: '' + @user;
';

DECLARE dbs CURSOR LOCAL FAST_FORWARD FOR
  SELECT name FROM sys.databases
  WHERE name LIKE @pattern AND state_desc = N'ONLINE' AND database_id > 4
  ORDER BY name;

OPEN dbs;
FETCH NEXT FROM dbs INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF @apply = 1
  BEGIN
    SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
    EXEC @proc @sql, N'@login sysname', @login = @login;
  END
  ELSE
    PRINT N'würde bearbeiten: ' + @db;
  FETCH NEXT FROM dbs INTO @db;
END;
CLOSE dbs;
DEALLOCATE dbs;

-- Prüfen: als malerHub-sync anmelden und in jeder DB ausführen. Erwartet nur CONNECT, SELECT,
-- SHOWPLAN/REFERENCES und VIEW … (so prüft es auch der Sync-Dienst beim Start, src/source/read-only.ts).
--   SELECT permission_name FROM sys.fn_my_permissions(NULL, 'DATABASE');
--
-- Gegenprobe als sysadmin, für welche DBs der Benutzer existiert:
--   EXEC sp_MSforeachdb N'USE [?]; IF DB_NAME() LIKE N''WinWorker[_]%'' SELECT DB_NAME() AS db, name, type_desc
--     FROM sys.database_principals WHERE sid = SUSER_SID(N''malerHub-sync'')';
--
-- Später weitere Mandanten (z. B. Zweitmandant): @pattern anpassen und erneut laufen lassen.
