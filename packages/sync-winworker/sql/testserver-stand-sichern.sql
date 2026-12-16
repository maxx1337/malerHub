-- Stand der WinWorker-DBs auf dem Docker-Testserver sichern (z. B. direkt nach dem Anonymisieren).
-- NIE auf dem Live-Server ausführen. Zurückholen: testserver-stand-zuruecksetzen.sql.
--
-- Sichert jede DB "WinWorker_*" als <DB>.bak in einen neuen Unterordner von @ordner:
--   /stand/<yyyyMMdd-HHmm>[_<@bezeichnung>]/WinWorker_Adressen_Standard.bak ...
-- Der Ordner /stand liegt auf dem Host (tools/testserver.ps1: <Root>\stand) und überlebt -Remove.
-- COPY_ONLY + CHECKSUM, danach RESTORE VERIFYONLY je Datei. Vorhandene Stände werden nie überschrieben.
--
-- Erst mit @apply = 0 laufen lassen (zeigt nur an), dann mit @apply = 1.

USE [master];
SET NOCOUNT ON;
SET XACT_ABORT ON;  -- jeder Fehler bricht das ganze Skript ab (keine falschen "OK"-Meldungen)

DECLARE @testServer  sysname       = N'winworker-test';  -- Hostname des Docker-Testservers
DECLARE @ordner      nvarchar(260) = N'/stand/';
DECLARE @bezeichnung nvarchar(50)  = N'';                -- optional, z. B. N'anonymisiert' (nur A-Z, 0-9, -, _)
DECLARE @apply       bit           = 0;                  -- 0 = nur anzeigen, 1 = ausführen

IF @@SERVERNAME IS NULL OR @@SERVERNAME <> @testServer
  THROW 50001, N'Falscher Server: @testServer stimmt nicht mit @@SERVERNAME überein. Abbruch.', 1;
IF EXISTS (SELECT 1 FROM sys.dm_exec_sessions WHERE session_id <> @@SPID AND program_name LIKE N'%WinWorker%')
  THROW 50002, N'Ein WinWorker-Programm ist mit diesem Server verbunden. Das ist kein reiner Test-Server. Abbruch.', 1;
IF @bezeichnung LIKE N'%[^A-Za-z0-9_-]%'
  THROW 50005, N'@bezeichnung darf nur Buchstaben (ohne Umlaute), Ziffern, - und _ enthalten.', 1;

-- Kein FORMAT(): braucht CLR, das es auf Azure SQL Edge nicht gibt.
DECLARE @jetzt datetime2(0) = SYSDATETIME();
DECLARE @stand nvarchar(100) = CONVERT(nchar(8), @jetzt, 112) + N'-' + REPLACE(CONVERT(nchar(5), @jetzt, 108), N':', N'')
  + CASE WHEN @bezeichnung = N'' THEN N'' ELSE N'_' + @bezeichnung END;
DECLARE @ziel nvarchar(400) = @ordner + @stand + N'/';
IF @ziel IS NULL OR @stand NOT LIKE N'[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]%'
  THROW 50008, N'Zielordner konnte nicht gebildet werden. Abbruch.', 1;

IF OBJECT_ID(N'tempdb..#vorhanden') IS NOT NULL DROP TABLE #vorhanden;
CREATE TABLE #vorhanden (subdirectory nvarchar(512), depth int, isfile bit);
INSERT #vorhanden EXEC master.sys.xp_dirtree @ordner, 1, 1;
IF EXISTS (SELECT 1 FROM #vorhanden WHERE isfile = 0 AND subdirectory = @stand)
  THROW 50006, N'Ein Stand mit diesem Namen existiert schon. Eine Minute warten oder @bezeichnung ändern.', 1;

IF NOT EXISTS (SELECT 1 FROM sys.databases WHERE name LIKE N'WinWorker[_]%' AND state_desc = N'ONLINE')
  THROW 50004, N'Keine WinWorker-Datenbanken auf diesem Server.', 1;

IF @apply = 1
  EXEC master.sys.xp_create_subdir @ziel;

DECLARE @db sysname, @datei nvarchar(600), @sql nvarchar(max), @anzahl int = 0;
DECLARE s CURSOR LOCAL FAST_FORWARD FOR
  SELECT name FROM sys.databases WHERE name LIKE N'WinWorker[_]%' AND state_desc = N'ONLINE' ORDER BY name;
OPEN s;
FETCH NEXT FROM s INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF @db LIKE N'%[^A-Za-z0-9_]%'
    PRINT N'übersprungen (DB-Name mit Sonderzeichen): ' + @db;
  ELSE
  BEGIN
    SET @datei = @ziel + @db + N'.bak';
    IF @apply = 1
    BEGIN
      SET @sql = N'BACKUP DATABASE ' + QUOTENAME(@db) + N' TO DISK = N' + QUOTENAME(@datei, N'''')
        + N' WITH COPY_ONLY, INIT, FORMAT, CHECKSUM, STATS = 50';
      EXEC (@sql);
      SET @sql = N'RESTORE VERIFYONLY FROM DISK = N' + QUOTENAME(@datei, N'''') + N' WITH CHECKSUM';
      EXEC (@sql);
      PRINT N'OK gesichert: ' + @db;
    END
    ELSE
      PRINT N'würde sichern: ' + @db + N' nach ' + @datei;
    SET @anzahl += 1;
  END;
  FETCH NEXT FROM s INTO @db;
END;
CLOSE s;
DEALLOCATE s;

PRINT CASE WHEN @apply = 1
  THEN N'Fertig: ' + CONVERT(nvarchar(10), @anzahl) + N' DBs im Stand ' + @stand
  ELSE N'Nur angezeigt (' + CONVERT(nvarchar(10), @anzahl) + N' DBs, Stand ' + @stand + N'). Für die Ausführung @apply = 1 setzen.' END;
