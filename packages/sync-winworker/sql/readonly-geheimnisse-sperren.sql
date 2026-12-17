-- MalerHub-Sync: dem Lese-Login das Lesen von Geheimnis-Spalten in WinWorker verbieten.
-- db_datareader erlaubt SELECT auf ALLE Tabellen, auch auf Passwörter, Passwort-Hashes, Schlüssel und
-- AWS-Zugangsdaten. MalerHub braucht davon nichts. Ausführen nach readonly-alle-dbs.sql, durch die IT/den Admin.
--
-- Spalten-DENY hat Vorrang vor db_datareader (getestet). Folge: SELECT * auf diese Tabellen schlägt für
-- malerHub-sync fehl (Fehler 230), Abfragen mit ausdrücklich genannten anderen Spalten funktionieren.
-- Die Tabelle Einstellungen.Einstellungen wird ganz gesperrt (sValue kann Zugangsdaten enthalten).
--
-- Gefunden in den DDL-Exporten vom 2026-12-16 (docs/winworker-analyse.md, Abschnitt Geheimnisse), ergänzt
-- 2026-12-17 nach Suche in der Testkopie. Muss zur Liste "Geheimnisse" in tools/rules.mjs passen.
-- Fehlende Tabellen/Spalten (andere WinWorker-Version) werden übersprungen und gemeldet.
-- Erst mit @apply = 0 laufen lassen (zeigt nur an), dann mit @apply = 1. Wiederholbar.

USE [master];
SET NOCOUNT ON;

DECLARE @login  sysname      = N'malerHub-sync';
DECLARE @suffix nvarchar(50) = N'_Standard';  -- WinWorker-Mandant
DECLARE @apply  bit          = 0;             -- 0 = nur anzeigen, 1 = ausführen

DECLARE @ziele TABLE (modul sysname, tabelle sysname, spalte sysname NULL);  -- spalte NULL = ganze Tabelle
INSERT @ziele VALUES
  (N'Personal',     N'LohnEmpfaenger',          N'Passwort'),
  (N'Personal',     N'LohnEmpfaenger',          N'sVotingDBPasswordHash'),
  (N'Personal',     N'LohnEmpfaenger',          N'sEncryptionKey'),
  (N'Personal',     N'LohnEmpfaenger',          N'sCrmPassword'),
  (N'Personal',     N'MandantenMitarbeiterIDs', N'sAwsAccessKeyID'),
  (N'Personal',     N'MandantenMitarbeiterIDs', N'sAwsSecretAccessKey'),
  (N'Adressen',     N'Kunden_Portalzugang',     N'sAwsAccessKeyID'),
  (N'Adressen',     N'Kunden_Portalzugang',     N'sAwsSecretKey'),
  (N'Adressen',     N'IdsLogins',               N'sIdsPasswort'),
  (N'Sperrungen',   N'Sperrungen',              N'sToken'),
  (N'Einstellungen', N'Einstellungen',          NULL);

DECLARE @db sysname, @tab sysname, @col sysname, @proc nvarchar(300), @obj nvarchar(600), @sql nvarchar(max);

DECLARE z CURSOR LOCAL FAST_FORWARD FOR
  SELECT N'WinWorker_' + modul + @suffix, tabelle, spalte FROM @ziele;
OPEN z;
FETCH NEXT FROM z INTO @db, @tab, @col;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @obj = QUOTENAME(@db) + N'.dbo.' + QUOTENAME(@tab);
  IF DB_ID(@db) IS NULL
    PRINT N'übersprungen (DB fehlt): ' + @db;
  ELSE IF OBJECT_ID(@obj, N'U') IS NULL
    PRINT N'übersprungen (Tabelle fehlt): ' + @obj;
  ELSE IF @col IS NOT NULL AND COL_LENGTH(@obj, @col) IS NULL
    PRINT N'übersprungen (Spalte fehlt): ' + @obj + N'.' + @col;
  ELSE
  BEGIN
    SET @sql = N'DENY SELECT ON dbo.' + QUOTENAME(@tab)
      + CASE WHEN @col IS NULL THEN N'' ELSE N' (' + QUOTENAME(@col) + N')' END
      + N' TO ' + QUOTENAME(@login);
    IF @apply = 1
    BEGIN
      SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
      EXEC @proc @sql;
      PRINT N'OK [' + @db + N']: ' + @sql;
    END
    ELSE
      PRINT N'würde ausführen [' + @db + N']: ' + @sql;
  END;
  FETCH NEXT FROM z INTO @db, @tab, @col;
END;
CLOSE z;
DEALLOCATE z;

-- Prüfen (als malerHub-sync): muss Fehler 230 liefern.
--   SELECT TOP 0 sCrmPassword FROM [WinWorker_Personal_Standard].dbo.LohnEmpfaenger;
