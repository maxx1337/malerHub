-- WinWorker-DBs auf dem Docker-Testserver auf einen gesicherten Stand zurücksetzen.
-- NIE auf dem Live-Server ausführen. Stand anlegen: testserver-stand-sichern.sql.
--
-- Spielt jede Datei <DB>.bak aus /stand/<@stand>/ mit REPLACE ein (Änderungen seit dem Stand gehen verloren).
-- @stand leer = neuester Stand (größter Ordnername). Offene Verbindungen zu den DBs werden getrennt.
-- DBs auf dem Server, die im Stand fehlen, bleiben unverändert und werden gemeldet.
--
-- Erst mit @apply = 0 laufen lassen (zeigt nur an), dann mit @apply = 1.

USE [master];
SET NOCOUNT ON;
SET XACT_ABORT ON;  -- jeder Fehler bricht das ganze Skript ab (keine falschen "OK"-Meldungen)

DECLARE @testServer sysname       = N'winworker-test';  -- Hostname des Docker-Testservers
DECLARE @ordner     nvarchar(260) = N'/stand/';
DECLARE @stand      nvarchar(100) = N'';                -- z. B. N'20261216-2230_anonymisiert', leer = neuester
DECLARE @apply      bit           = 0;                  -- 0 = nur anzeigen, 1 = ausführen

IF @@SERVERNAME IS NULL OR @@SERVERNAME <> @testServer
  THROW 50001, N'Falscher Server: @testServer stimmt nicht mit @@SERVERNAME überein. Abbruch.', 1;
IF EXISTS (SELECT 1 FROM sys.dm_exec_sessions WHERE session_id <> @@SPID AND program_name LIKE N'%WinWorker%')
  THROW 50002, N'Ein WinWorker-Programm ist mit diesem Server verbunden. Das ist kein reiner Test-Server. Abbruch.', 1;

IF OBJECT_ID(N'tempdb..#staende') IS NOT NULL DROP TABLE #staende;
IF OBJECT_ID(N'tempdb..#dateien') IS NOT NULL DROP TABLE #dateien;
CREATE TABLE #staende (subdirectory nvarchar(512), depth int, isfile bit);
CREATE TABLE #dateien (subdirectory nvarchar(512), depth int, isfile bit);
INSERT #staende EXEC master.sys.xp_dirtree @ordner, 1, 1;

PRINT N'Vorhandene Stände:';
DECLARE @name nvarchar(512);
DECLARE l CURSOR LOCAL FAST_FORWARD FOR
  SELECT subdirectory FROM #staende WHERE isfile = 0 ORDER BY subdirectory;
OPEN l;
FETCH NEXT FROM l INTO @name;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT N'  ' + @name;
  FETCH NEXT FROM l INTO @name;
END;
CLOSE l;
DEALLOCATE l;

IF @stand = N''
  SELECT @stand = MAX(subdirectory) FROM #staende WHERE isfile = 0 AND subdirectory LIKE N'[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]%';
IF @stand IS NULL OR NOT EXISTS (SELECT 1 FROM #staende WHERE isfile = 0 AND subdirectory = @stand)
  THROW 50007, N'Stand nicht gefunden. Namen siehe "Vorhandene Stände" oben.', 1;
IF @stand LIKE N'%[^A-Za-z0-9_-]%'
  THROW 50005, N'Ungültiger Name für @stand.', 1;

DECLARE @quelle nvarchar(400) = @ordner + @stand + N'/';
INSERT #dateien EXEC master.sys.xp_dirtree @quelle, 1, 1;
IF NOT EXISTS (SELECT 1 FROM #dateien WHERE isfile = 1 AND subdirectory LIKE N'WinWorker[_]%.bak')
  THROW 50004, N'Im Stand liegen keine WinWorker-Sicherungen (WinWorker_*.bak).', 1;

PRINT N'Stand: ' + @stand;

DECLARE @datei nvarchar(512), @db sysname, @sql nvarchar(max), @anzahl int = 0;
DECLARE r CURSOR LOCAL FAST_FORWARD FOR
  SELECT subdirectory, LEFT(subdirectory, LEN(subdirectory) - 4)
  FROM #dateien WHERE isfile = 1 AND subdirectory LIKE N'WinWorker[_]%.bak' ORDER BY subdirectory;
OPEN r;
FETCH NEXT FROM r INTO @datei, @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF @db LIKE N'%[^A-Za-z0-9_]%'
    PRINT N'übersprungen (DB-Name nicht erkannt): ' + @datei;
  ELSE IF @apply = 1
  BEGIN
    IF DB_ID(@db) IS NOT NULL
      EXEC (N'ALTER DATABASE ' + @db + N' SET SINGLE_USER WITH ROLLBACK IMMEDIATE');
    SET @sql = N'RESTORE DATABASE ' + QUOTENAME(@db) + N' FROM DISK = N' + QUOTENAME(@quelle + @datei, N'''')
      + N' WITH REPLACE, RECOVERY, CHECKSUM, STATS = 50';
    EXEC (@sql);
    EXEC (N'ALTER DATABASE ' + @db + N' SET MULTI_USER');
    PRINT N'OK zurückgesetzt: ' + @db;
    SET @anzahl += 1;
  END
  ELSE
  BEGIN
    PRINT N'würde zurücksetzen: ' + @db + CASE WHEN DB_ID(@db) IS NULL THEN N' (neu anlegen)' ELSE N'' END;
    SET @anzahl += 1;
  END;
  FETCH NEXT FROM r INTO @datei, @db;
END;
CLOSE r;
DEALLOCATE r;

DECLARE n CURSOR LOCAL FAST_FORWARD FOR
  SELECT d.name FROM sys.databases AS d
  WHERE d.name LIKE N'WinWorker[_]%'
    AND NOT EXISTS (SELECT 1 FROM #dateien AS f WHERE f.isfile = 1 AND f.subdirectory = d.name + N'.bak')
  ORDER BY d.name;
OPEN n;
FETCH NEXT FROM n INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT N'nicht im Stand, unverändert: ' + @db;
  FETCH NEXT FROM n INTO @db;
END;
CLOSE n;
DEALLOCATE n;

PRINT CASE WHEN @apply = 1
  THEN N'Fertig: ' + CONVERT(nvarchar(10), @anzahl) + N' DBs auf Stand ' + @stand + N' zurückgesetzt.'
  ELSE N'Nur angezeigt (' + CONVERT(nvarchar(10), @anzahl) + N' DBs). Für die Ausführung @apply = 1 setzen.' END;
