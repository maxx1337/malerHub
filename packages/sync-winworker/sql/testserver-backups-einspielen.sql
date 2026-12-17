-- WinWorker-Backups (*.dat) auf dem Docker-Testserver einspielen. NIE auf dem Live-Server ausführen.
-- Testserver anlegen: tools/testserver.ps1 (Hostname winworker-test, Backup-Ordner im Container: /backup).
--
-- Für jede Datei *.dat im Ordner @ordner:
--   * DB-Name aus dem Dateinamen (Teil ab "WinWorker_", z. B. WWSQLBackup_202612152200_243_WinWorker_Adressen_Standard.dat)
--   * logische Dateinamen aus dem Backup (RESTORE FILELISTONLY), Dateien in den Standard-Datenordner verschieben
--   * mehrere Backups derselben DB: das mit dem größten Dateinamen (= neuester Zeitstempel) wird genommen
--   * vorhandene DB: übersprungen, außer @ersetzen = 1
-- Danach SOFORT anonymisieren-testkopie.sql ausführen, bevor irgendjemand anderes auf die DBs zugreift.
--
-- Erst mit @apply = 0 laufen lassen (zeigt nur an), dann mit @apply = 1.

USE [master];
SET NOCOUNT ON;

DECLARE @testServer sysname       = N'winworker-test';  -- Hostname des Docker-Testservers
DECLARE @ordner     nvarchar(260) = N'/backup/';
DECLARE @ersetzen   bit           = 0;                  -- 1 = vorhandene DBs überschreiben
DECLARE @apply      bit           = 0;                  -- 0 = nur anzeigen, 1 = ausführen

IF @@SERVERNAME IS NULL OR @@SERVERNAME <> @testServer
  THROW 50001, N'Falscher Server: @testServer stimmt nicht mit @@SERVERNAME überein. Abbruch.', 1;
IF EXISTS (SELECT 1 FROM sys.dm_exec_sessions WHERE session_id <> @@SPID AND program_name LIKE N'%WinWorker%')
  THROW 50002, N'Ein WinWorker-Programm ist mit diesem Server verbunden. Das ist kein reiner Test-Server. Abbruch.', 1;

DECLARE @datenpfad nvarchar(260) = CONVERT(nvarchar(260), SERVERPROPERTY('InstanceDefaultDataPath'));
DECLARE @logpfad   nvarchar(260) = CONVERT(nvarchar(260), SERVERPROPERTY('InstanceDefaultLogPath'));

IF OBJECT_ID(N'tempdb..#dateien') IS NOT NULL DROP TABLE #dateien;
IF OBJECT_ID(N'tempdb..#plan') IS NOT NULL DROP TABLE #plan;
IF OBJECT_ID(N'tempdb..#fl') IS NOT NULL DROP TABLE #fl;
CREATE TABLE #dateien (subdirectory nvarchar(512), depth int, isfile bit);
INSERT #dateien EXEC master.sys.xp_dirtree @ordner, 1, 1;

-- Spalten von RESTORE FILELISTONLY ab SQL Server 2016 (auch Azure SQL Edge).
CREATE TABLE #fl (
  LogicalName nvarchar(128), PhysicalName nvarchar(260), [Type] char(1), FileGroupName nvarchar(128), Size numeric(20,0),
  MaxSize numeric(20,0), FileId bigint, CreateLSN numeric(25,0), DropLSN numeric(25,0), UniqueId uniqueidentifier,
  ReadOnlyLSN numeric(25,0), ReadWriteLSN numeric(25,0), BackupSizeInBytes bigint, SourceBlockSize int,
  FileGroupId int, LogGroupGUID uniqueidentifier, DifferentialBaseLSN numeric(25,0), DifferentialBaseGUID uniqueidentifier,
  IsReadOnly bit, IsPresent bit, TDEThumbprint varbinary(32), SnapshotUrl nvarchar(360));

SELECT d.subdirectory AS datei,
  LEFT(SUBSTRING(d.subdirectory, CHARINDEX(N'WinWorker_', d.subdirectory), 260),
       LEN(SUBSTRING(d.subdirectory, CHARINDEX(N'WinWorker_', d.subdirectory), 260)) - 4) AS db
INTO #plan
FROM #dateien AS d
WHERE d.isfile = 1 AND d.subdirectory LIKE N'%WinWorker[_]%.dat';

IF NOT EXISTS (SELECT 1 FROM #plan)
  THROW 50004, N'Keine WinWorker-Backups (*WinWorker_*.dat) im Ordner gefunden.', 1;

-- Ältere Backups derselben DB melden und weglassen.
DECLARE @datei nvarchar(512), @db sysname, @sql nvarchar(max), @move nvarchar(max);
DECLARE alt CURSOR LOCAL FAST_FORWARD FOR
  SELECT p.datei FROM #plan AS p WHERE EXISTS (SELECT 1 FROM #plan AS n WHERE n.db = p.db AND n.datei > p.datei);
OPEN alt;
FETCH NEXT FROM alt INTO @datei;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT N'übersprungen (neueres Backup vorhanden): ' + @datei;
  DELETE FROM #plan WHERE datei = @datei;
  FETCH NEXT FROM alt INTO @datei;
END;
CLOSE alt;
DEALLOCATE alt;

DECLARE b CURSOR LOCAL FAST_FORWARD FOR SELECT datei, db FROM #plan ORDER BY db;
OPEN b;
FETCH NEXT FROM b INTO @datei, @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF @db NOT LIKE N'WinWorker[_]%[_]%' OR @db LIKE N'%[^A-Za-z0-9_]%'
    PRINT N'übersprungen (DB-Name nicht erkannt): ' + @datei;
  ELSE IF DB_ID(@db) IS NOT NULL AND @ersetzen = 0
    PRINT N'übersprungen (DB existiert, @ersetzen = 0): ' + @db;
  ELSE
  BEGIN
    TRUNCATE TABLE #fl;
    SET @sql = N'RESTORE FILELISTONLY FROM DISK = N' + QUOTENAME(@ordner + @datei, N'''');
    INSERT #fl EXEC (@sql);

    SET @move = N'';
    SELECT @move += N', MOVE N' + QUOTENAME(LogicalName, N'''') + N' TO N'
        + QUOTENAME(CASE WHEN [Type] = 'L' THEN @logpfad ELSE @datenpfad END + @db + N'_' + LogicalName
          + CASE WHEN [Type] = 'L' THEN N'.ldf' WHEN FileId = 1 THEN N'.mdf' ELSE N'.ndf' END, N'''')
    FROM #fl ORDER BY FileId;

    SET @sql = N'RESTORE DATABASE ' + QUOTENAME(@db) + N' FROM DISK = N' + QUOTENAME(@ordner + @datei, N'''')
      + N' WITH RECOVERY, STATS = 25' + @move + CASE WHEN @ersetzen = 1 THEN N', REPLACE' ELSE N'' END;

    IF @apply = 1
    BEGIN
      IF DB_ID(@db) IS NOT NULL
        EXEC (N'ALTER DATABASE ' + @db + N' SET SINGLE_USER WITH ROLLBACK IMMEDIATE');
      EXEC (@sql);
      -- Testkopie: einfaches Wiederherstellungsmodell, kein wachsendes Log beim Anonymisieren.
      EXEC (N'ALTER DATABASE ' + @db + N' SET RECOVERY SIMPLE; ALTER DATABASE ' + @db + N' SET MULTI_USER');
      PRINT N'OK eingespielt: ' + @db + N' (' + @datei + N')';
    END
    ELSE
      PRINT N'würde einspielen: ' + @db + N' aus ' + @datei;
  END;
  FETCH NEXT FROM b INTO @datei, @db;
END;
CLOSE b;
DEALLOCATE b;

PRINT CASE WHEN @apply = 1
  THEN N'Fertig. Jetzt anonymisieren-testkopie.sql ausführen.'
  ELSE N'Nur angezeigt. Für die Ausführung @apply = 1 setzen.' END;
