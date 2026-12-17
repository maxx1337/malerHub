-- WinWorker-TESTKOPIE anonymisieren (pseudonymisieren). NIE auf dem Live-Server ausführen.
-- ERZEUGTE DATEI: nicht von Hand ändern. Vorlage tools/anonymize-template.sql, Regeln tools/rules.mjs,
-- neu bauen mit `node tools/build-anonymize.mjs <ddl-ordner>`, testen mit `node tools/test-anonymize.mjs <ddl-ordner>`.
--
-- Zweck: Ein wiederhergestelltes Backup der WinWorker-DBs auf einem eigenen Test-Server so verändern,
-- dass MalerHub dagegen entwickeln und testen kann, ohne echte Personendaten zu sehen.
-- Ausführen durch die IT/den Admin auf dem TEST-Server, nachdem alle DBs eines Mandanten wiederhergestellt sind.
--
-- Was passiert (Regelliste unten, erzeugt mit tools/build-anonymize.mjs aus den DDL-Exporten, /*ANZAHL*/):
--   NAME/ADR/USER/DATEI  Namen, Adressen, Windows-Benutzer/Rechner, Dateinamen -> Pseudonym "Name-1A2B3C…"
--                        (gleicher Originalwert -> gleiches Pseudonym in allen Tabellen/DBs, Verknüpfungen bleiben)
--   PLZ / TEL / MAIL     5-stellige Zahl / Telefonnummer "0…" / "…@example.test", ebenfalls aus dem Hash
--   TEXT                 Freitexte (Memo, Bemerkung, Notiz, Hinweis, Log-Infos, Verwendungszweck …) -> "anonymisiert"
--   LEER                 Bank, Steuer-IDs, Geheimnisse, Geburtsdatum, Geodaten, Stundenlohn, Adress-XML -> NULL
--   Tabelle leeren       Mitschreibung.Mitarbeiterortungen (Standortdaten)
-- Nicht verändert: Schlüssel, Beträge, Mengen, Datumswerte (außer oben), Katalog-/Leistungstexte, Positionstexte.
--
-- Pseudonyme sind mit einem zufälligen Salz pro Lauf gebildet (nicht gespeichert, nicht umkehrbar).
-- Es bleibt eine Pseudonymisierung: Datensätze sind über Schlüssel weiter verknüpft. Die Kopie daher
-- nicht weitergeben. Gelöschte Inhalte können bis zum Überschreiben in Datendateien/Log stehen bleiben:
-- von der anonymisierten DB kein Backup weitergeben, nur per SQL darauf zugreifen.
--
-- Schutz gegen falschen Server:
--   1. @testServer muss genau @@SERVERNAME des Test-Servers sein (SELECT @@SERVERNAME), sonst Abbruch.
--      Voreinstellung: der Docker-Testserver aus tools/testserver.ps1 (Hostname winworker-test).
--   2. Abbruch, wenn ein WinWorker-Programm mit dem Server verbunden ist.
--   3. Schreiben nur mit @apply = 1 UND @bestaetigung = N'TESTKOPIE ANONYMISIEREN'.
-- Erst mit @apply = 0 laufen lassen (zeigt nur an), dann mit @apply = 1. Wiederholbar.
-- Danach den Prüfteil am Ende ausführen.

USE [master];
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @testServer   sysname       = N'winworker-test'; -- Hostname des Docker-Testservers (tools/testserver.ps1)
DECLARE @suffix       nvarchar(50)  = N'_Standard';   -- WinWorker-Mandant
DECLARE @apply        bit           = 0;              -- 0 = nur anzeigen, 1 = ausführen
DECLARE @bestaetigung nvarchar(100) = N'';            -- für @apply = 1: N'TESTKOPIE ANONYMISIEREN'

IF @@SERVERNAME IS NULL OR @@SERVERNAME <> @testServer
  THROW 50001, N'Falscher Server: @testServer stimmt nicht mit @@SERVERNAME überein. Abbruch.', 1;
IF EXISTS (SELECT 1 FROM sys.dm_exec_sessions WHERE session_id <> @@SPID AND program_name LIKE N'%WinWorker%')
  THROW 50002, N'Ein WinWorker-Programm ist mit diesem Server verbunden. Das ist kein reiner Test-Server. Abbruch.', 1;
IF @apply = 1 AND @bestaetigung <> N'TESTKOPIE ANONYMISIEREN'
  THROW 50003, N'Für @apply = 1 muss @bestaetigung = N''TESTKOPIE ANONYMISIEREN'' gesetzt sein.', 1;

DECLARE @salt nvarchar(36) = CONVERT(nvarchar(36), NEWID());

IF OBJECT_ID(N'tempdb..#regeln') IS NOT NULL DROP TABLE #regeln;
IF OBJECT_ID(N'tempdb..#spalten') IS NOT NULL DROP TABLE #spalten;
CREATE TABLE #regeln (modul sysname, tabelle sysname, spalte sysname, art varchar(10));
CREATE TABLE #spalten (db sysname, tabelle sysname, spalte sysname, typ sysname, max_length int, is_nullable bit, is_computed bit);

INSERT #regeln (modul, tabelle, spalte, art) VALUES
/*REGELN*/;

DECLARE @leeren TABLE (modul sysname, tabelle sysname);
INSERT @leeren VALUES
/*LEEREN*/;

-- Spalteninformationen aus allen betroffenen DBs holen.
DECLARE @db sysname, @tab sysname, @proc nvarchar(300), @sql nvarchar(max), @n int;
DECLARE dbs CURSOR LOCAL FAST_FORWARD FOR
  SELECT DISTINCT N'WinWorker_' + modul + @suffix FROM #regeln;
OPEN dbs;
FETCH NEXT FROM dbs INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF DB_ID(@db) IS NULL
    PRINT N'übersprungen (DB fehlt): ' + @db;
  ELSE
  BEGIN
    SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
    INSERT #spalten
      EXEC @proc N'SELECT DB_NAME(), t.name, c.name, ty.name, c.max_length, c.is_nullable, c.is_computed
        FROM sys.tables AS t
        JOIN sys.columns AS c ON c.object_id = t.object_id
        JOIN sys.types AS ty ON ty.user_type_id = c.user_type_id
        WHERE t.schema_id = SCHEMA_ID(N''dbo'')';
  END;
  FETCH NEXT FROM dbs INTO @db;
END;
CLOSE dbs;
DEALLOCATE dbs;

-- Regeln ohne passende Spalte melden (andere WinWorker-Version).
DECLARE @fehlt nvarchar(max);
DECLARE f CURSOR LOCAL FAST_FORWARD FOR
  SELECT r.modul + N'.' + r.tabelle + N'.' + r.spalte FROM #regeln AS r
  WHERE DB_ID(N'WinWorker_' + r.modul + @suffix) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM #spalten AS s WHERE s.db = N'WinWorker_' + r.modul + @suffix
                    AND s.tabelle = r.tabelle COLLATE DATABASE_DEFAULT AND s.spalte = r.spalte COLLATE DATABASE_DEFAULT)
  ORDER BY 1;
OPEN f;
FETCH NEXT FROM f INTO @fehlt;
WHILE @@FETCH_STATUS = 0
BEGIN
  PRINT N'übersprungen (Spalte fehlt): ' + @fehlt;
  FETCH NEXT FROM f INTO @fehlt;
END;
CLOSE f;
DEALLOCATE f;

-- Pro Tabelle ein UPDATE mit allen Regeln dieser Tabelle.
DECLARE @spalte sysname, @typ sysname, @len int, @nullable bit, @art varchar(10);
DECLARE @c nvarchar(300), @src nvarchar(600), @hb nvarchar(1000), @h nvarchar(1200), @leer nvarchar(100),
        @v nvarchar(max), @prefix nvarchar(20), @set nvarchar(max), @arten nvarchar(400), @istText bit;

DECLARE tabs CURSOR LOCAL FAST_FORWARD FOR
  SELECT DISTINCT s.db, s.tabelle
  FROM #regeln AS r
  JOIN #spalten AS s ON s.db = N'WinWorker_' + r.modul + @suffix
    AND s.tabelle = r.tabelle COLLATE DATABASE_DEFAULT AND s.spalte = r.spalte COLLATE DATABASE_DEFAULT
  WHERE s.is_computed = 0
  ORDER BY s.db, s.tabelle;
OPEN tabs;
FETCH NEXT FROM tabs INTO @db, @tab;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @set = N'';
  SET @arten = N'';
  DECLARE cols CURSOR LOCAL FAST_FORWARD FOR
    SELECT s.spalte, s.typ,
      CASE WHEN s.max_length = -1 THEN -1 WHEN s.typ IN (N'nchar', N'nvarchar') THEN s.max_length / 2 ELSE s.max_length END,
      s.is_nullable, r.art
    FROM #regeln AS r
    JOIN #spalten AS s ON s.db = N'WinWorker_' + r.modul + @suffix
      AND s.tabelle = r.tabelle COLLATE DATABASE_DEFAULT AND s.spalte = r.spalte COLLATE DATABASE_DEFAULT
    WHERE s.db = @db AND s.tabelle = @tab AND s.is_computed = 0
    ORDER BY s.spalte;
  OPEN cols;
  FETCH NEXT FROM cols INTO @spalte, @typ, @len, @nullable, @art;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    SET @c = QUOTENAME(@spalte);
    SET @istText = CASE WHEN @typ IN (N'char', N'varchar', N'nchar', N'nvarchar', N'text', N'ntext') THEN 1 ELSE 0 END;
    IF @typ IN (N'text', N'ntext') SET @len = -1;
    SET @leer = CASE
      WHEN @nullable = 1 THEN N'NULL'
      WHEN @istText = 1 THEN N''''''
      WHEN @typ IN (N'date', N'datetime', N'datetime2', N'smalldatetime', N'datetimeoffset') THEN N'''19000101'''
      WHEN @typ IN (N'binary', N'varbinary', N'image') THEN N'0x'
      WHEN @typ = N'uniqueidentifier' THEN N'''00000000-0000-0000-0000-000000000000'''
      ELSE N'0' END;
    -- 3900 Zeichen: HASHBYTES nimmt vor SQL Server 2016 höchstens 8000 Byte (inkl. Salz).
    SET @src = N'CAST(SUBSTRING(' + @c + N', 1, 3900) AS nvarchar(3900))';
    SET @hb = N'HASHBYTES(''SHA2_256'', @salt + UPPER(LTRIM(RTRIM(' + @src + N'))))';
    SET @h = N'CONVERT(varchar(64), ' + @hb + N', 2)';

    IF @art = 'LEER' OR @istText = 0
      SET @v = @leer;
    ELSE
    BEGIN
      SET @v = CASE @art
        WHEN 'TEXT' THEN CASE WHEN @len = -1 OR @len >= 12 THEN N'''anonymisiert''' ELSE N'''x''' END
        WHEN 'PLZ'  THEN N'RIGHT(''0000'' + CAST(CONVERT(bigint, CONVERT(binary(4), ' + @hb + N')) % 100000 AS varchar(5)), 5)'
        WHEN 'TEL'  THEN N'''0'' + RIGHT(''00000000'' + CAST(CONVERT(bigint, CONVERT(binary(4), ' + @hb + N')) % 1000000000 AS varchar(9)), 9)'
        WHEN 'MAIL' THEN N'LOWER(LEFT(' + @h + N', 10)) + ''@example.test'''
        ELSE NULL END;
      IF @v IS NULL
      BEGIN
        SET @prefix = CASE
          WHEN @art = 'NAME' THEN N'Name-'
          WHEN @art = 'USER' THEN N'User-'
          WHEN @art = 'DATEI' THEN N'Datei-'
          WHEN @spalte LIKE N'%Ort' THEN N'Ort-'
          WHEN @spalte LIKE N'%Stra%' THEN N'Straße-'
          ELSE N'Adr-' END;
        SET @v = CASE WHEN @len = -1 OR @len >= LEN(@prefix) + 8
          THEN N'N''' + @prefix + N''' + LEFT(' + @h + N', 12)'
          ELSE @h END;
      END;
      IF @len <> -1 SET @v = N'LEFT(' + @v + N', ' + CAST(@len AS nvarchar(10)) + N')';
      SET @v = N'CASE WHEN ' + @c + N' IS NULL OR DATALENGTH(' + @c + N') = 0 THEN ' + @c + N' ELSE ' + @v + N' END';
    END;

    SET @set += CASE WHEN @set = N'' THEN N'' ELSE N',' + NCHAR(10) + N'  ' END + @c + N' = ' + @v;
    SET @arten += CASE WHEN @arten = N'' THEN N'' ELSE N', ' END + @spalte + N':' + @art;
    FETCH NEXT FROM cols INTO @spalte, @typ, @len, @nullable, @art;
  END;
  CLOSE cols;
  DEALLOCATE cols;

  SET @sql = N'UPDATE dbo.' + QUOTENAME(@tab) + N' SET' + NCHAR(10) + N'  ' + @set + N';' + NCHAR(10) + N'SET @n = @@ROWCOUNT;';
  IF @apply = 1
  BEGIN
    SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
    EXEC @proc @sql, N'@salt nvarchar(36), @n int OUTPUT', @salt = @salt, @n = @n OUTPUT;
    PRINT N'OK [' + @db + N'].' + @tab + N': ' + CAST(@n AS nvarchar(20)) + N' Zeilen (' + @arten + N')';
  END
  ELSE
    PRINT N'würde ändern [' + @db + N'].' + @tab + N': ' + @arten;
  FETCH NEXT FROM tabs INTO @db, @tab;
END;
CLOSE tabs;
DEALLOCATE tabs;

-- Tabellen mit Standortdaten leeren.
DECLARE l CURSOR LOCAL FAST_FORWARD FOR SELECT N'WinWorker_' + modul + @suffix, tabelle FROM @leeren;
OPEN l;
FETCH NEXT FROM l INTO @db, @tab;
WHILE @@FETCH_STATUS = 0
BEGIN
  IF OBJECT_ID(QUOTENAME(@db) + N'.dbo.' + QUOTENAME(@tab), N'U') IS NULL
    PRINT N'übersprungen (Tabelle fehlt): ' + @db + N'.' + @tab;
  ELSE IF @apply = 1
  BEGIN
    SET @proc = QUOTENAME(@db) + N'.sys.sp_executesql';
    SET @sql = N'DELETE FROM dbo.' + QUOTENAME(@tab) + N'; SET @n = @@ROWCOUNT;';
    EXEC @proc @sql, N'@n int OUTPUT', @n = @n OUTPUT;
    PRINT N'OK geleert [' + @db + N'].' + @tab + N': ' + CAST(@n AS nvarchar(20)) + N' Zeilen';
  END
  ELSE
    PRINT N'würde leeren [' + @db + N'].' + @tab;
  FETCH NEXT FROM l INTO @db, @tab;
END;
CLOSE l;
DEALLOCATE l;

PRINT CASE WHEN @apply = 1 THEN N'Fertig. Jetzt den Prüfteil ausführen.' ELSE N'Nur angezeigt. Für die Ausführung @apply = 1 und @bestaetigung setzen.' END;

-- Prüfteil (nach @apply = 1, Mandant ggf. anpassen). Alle Zahlen müssen 0 sein:
--   SELECT
--     (SELECT COUNT(*) FROM [WinWorker_Adressen_Standard].dbo.Kunden WHERE sName NOT LIKE N'Name-%' AND DATALENGTH(sName) > 0) AS kunden_name,
--     (SELECT COUNT(*) FROM [WinWorker_Adressen_Standard].dbo.Kunden WHERE sIBAN IS NOT NULL) AS kunden_iban,
--     (SELECT COUNT(*) FROM [WinWorker_Personal_Standard].dbo.LohnEmpfaenger WHERE sVorname NOT LIKE N'Name-%' AND DATALENGTH(sVorname) > 0) AS ma_vorname,
--     (SELECT COUNT(*) FROM [WinWorker_Personal_Standard].dbo.LohnEmpfaenger WHERE GeburtsDatum IS NOT NULL) AS ma_geburtsdatum,
--     (SELECT COUNT(*) FROM [WinWorker_Projekte_Standard].dbo.Projekte WHERE sBauvorhaben NOT LIKE N'Adr-%' AND DATALENGTH(sBauvorhaben) > 0) AS projekt_bv,
--     (SELECT COUNT(*) FROM [WinWorker_Mitschreibung_Standard].dbo.Mitarbeiterortungen) AS ortungen;
