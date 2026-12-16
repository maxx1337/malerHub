-- Schema-Inventar aller WinWorker-Datenbanken, auf die der angemeldete Benutzer Zugriff hat.
-- Als malerHub-sync ausführen (SSMS). Liest nur Metadaten (Tabellen, Spalten, Schlüssel, Zeilenzahlen),
-- keine Inhalte. Ergebnis je Abschnitt als CSV speichern (SSMS: Ergebnis rechts klicken, "Speichern unter").
--
-- Ergebnis 1: Tabellen/Sichten mit Zeilenzahl
-- Ergebnis 2: Spalten mit Datentyp, NULL, Primärschlüssel
-- Ergebnis 3: Fremdschlüssel (falls WinWorker welche anlegt)

-- In master starten: in den WinWorker-DBs ist EXECUTE per DENY gesperrt.
-- Die WinWorker-DBs haben unterschiedliche Sortierungen (Latin1_General_CI_AS / SQL_Latin1_General_CP1_CI_AS),
-- daher alle Textspalten mit COLLATE DATABASE_DEFAULT, sonst Fehler 451 bei UNION ALL/ORDER BY.
USE [master];
SET NOCOUNT ON;

DECLARE @pattern nvarchar(200) = N'WinWorker[_]%';
DECLARE @db sysname, @t nvarchar(max) = N'', @c nvarchar(max) = N'', @f nvarchar(max) = N'', @q nvarchar(300);

DECLARE dbs CURSOR LOCAL FAST_FORWARD FOR
  SELECT name FROM sys.databases
  WHERE name LIKE @pattern AND state_desc = N'ONLINE' AND HAS_DBACCESS(name) = 1
  ORDER BY name;

OPEN dbs;
FETCH NEXT FROM dbs INTO @db;
WHILE @@FETCH_STATUS = 0
BEGIN
  SET @q = QUOTENAME(@db);

  SET @t += CASE WHEN @t = N'' THEN N'' ELSE N' UNION ALL ' END + N'
    SELECT N' + QUOTENAME(@db, '''') + N' AS db, s.name COLLATE DATABASE_DEFAULT AS schema_name,
      o.name COLLATE DATABASE_DEFAULT AS object_name, o.type_desc COLLATE DATABASE_DEFAULT AS type_desc,
      (SELECT SUM(p.rows) FROM ' + @q + N'.sys.partitions AS p WHERE p.object_id = o.object_id AND p.index_id IN (0, 1)) AS row_count,
      o.create_date, o.modify_date
    FROM ' + @q + N'.sys.objects AS o JOIN ' + @q + N'.sys.schemas AS s ON s.schema_id = o.schema_id
    WHERE o.is_ms_shipped = 0 AND o.type IN (''U'', ''V'')';

  SET @c += CASE WHEN @c = N'' THEN N'' ELSE N' UNION ALL ' END + N'
    SELECT N' + QUOTENAME(@db, '''') + N' AS db, s.name COLLATE DATABASE_DEFAULT AS schema_name,
      o.name COLLATE DATABASE_DEFAULT AS object_name, c.column_id, c.name COLLATE DATABASE_DEFAULT AS column_name,
      ty.name COLLATE DATABASE_DEFAULT AS data_type, c.max_length, c.precision, c.scale, c.is_nullable, c.is_identity,
      CASE WHEN ic.column_id IS NULL THEN 0 ELSE 1 END AS is_pk
    FROM ' + @q + N'.sys.columns AS c
    JOIN ' + @q + N'.sys.objects AS o ON o.object_id = c.object_id
    JOIN ' + @q + N'.sys.schemas AS s ON s.schema_id = o.schema_id
    JOIN ' + @q + N'.sys.types AS ty ON ty.user_type_id = c.user_type_id
    LEFT JOIN ' + @q + N'.sys.indexes AS i ON i.object_id = o.object_id AND i.is_primary_key = 1
    LEFT JOIN ' + @q + N'.sys.index_columns AS ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.column_id = c.column_id
    WHERE o.is_ms_shipped = 0 AND o.type IN (''U'', ''V'')';

  SET @f += CASE WHEN @f = N'' THEN N'' ELSE N' UNION ALL ' END + N'
    SELECT N' + QUOTENAME(@db, '''') + N' AS db, fk.name COLLATE DATABASE_DEFAULT AS fk_name,
      (OBJECT_SCHEMA_NAME(fk.parent_object_id, DB_ID(N' + QUOTENAME(@db, '''') + N')) + N''.'' + OBJECT_NAME(fk.parent_object_id, DB_ID(N' + QUOTENAME(@db, '''') + N'))) COLLATE DATABASE_DEFAULT AS from_table,
      pc.name COLLATE DATABASE_DEFAULT AS from_column,
      (OBJECT_SCHEMA_NAME(fk.referenced_object_id, DB_ID(N' + QUOTENAME(@db, '''') + N')) + N''.'' + OBJECT_NAME(fk.referenced_object_id, DB_ID(N' + QUOTENAME(@db, '''') + N'))) COLLATE DATABASE_DEFAULT AS to_table,
      rc.name COLLATE DATABASE_DEFAULT AS to_column
    FROM ' + @q + N'.sys.foreign_keys AS fk
    JOIN ' + @q + N'.sys.foreign_key_columns AS fkc ON fkc.constraint_object_id = fk.object_id
    JOIN ' + @q + N'.sys.columns AS pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id
    JOIN ' + @q + N'.sys.columns AS rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id';

  FETCH NEXT FROM dbs INTO @db;
END;
CLOSE dbs;
DEALLOCATE dbs;

IF @t = N'' THROW 50001, N'Keine WinWorker-Datenbank mit Zugriff gefunden.', 1;

SET @t = N'SELECT * FROM (' + @t + N') AS x ORDER BY db, schema_name, object_name';
SET @c = N'SELECT * FROM (' + @c + N') AS x ORDER BY db, schema_name, object_name, column_id';
SET @f = N'SELECT * FROM (' + @f + N') AS x ORDER BY db, from_table, fk_name';

EXEC sys.sp_executesql @t;
EXEC sys.sp_executesql @c;
EXEC sys.sp_executesql @f;
