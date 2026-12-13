/**
 * Schutz gegen versehentliches Schreiben in WinWorker – zusätzlich zum Read-only-DB-Benutzer
 * (siehe ../sql/readonly-login.sql) und `ApplicationIntent=ReadOnly`.
 */

const FORBIDDEN_KEYWORDS =
  /\b(insert|update|delete|merge|exec|execute|drop|alter|create|truncate|grant|revoke|deny|into|declare|set|use|bulk|backup|restore|dbcc|shutdown|kill|waitfor|reconfigure|openrowset|openquery|opendatasource|sp_\w*|xp_\w*)\b/i;

/** Erlaubt genau eine SELECT-Abfrage (optional mit CTE), ohne Kommentare und ohne Mehrfachanweisungen. */
export function assertReadOnlyQuery(query: string): void {
  // Bezeichner in [ ] und Textliterale ausblenden, damit z. B. [Set] oder 'Delete' nicht stören.
  const q = query
    .trim()
    .replace(/\[[^\]]*\]/g, "[]")
    .replace(/'(?:[^']|'')*'/g, "''");
  if (!/^(select|with)\b/i.test(q)) throw new Error("Nur SELECT-Abfragen sind erlaubt.");
  if (/;|--|\/\*/.test(q)) throw new Error("Keine Kommentare oder Mehrfachanweisungen in Abfragen.");
  const match = FORBIDDEN_KEYWORDS.exec(q);
  if (match) throw new Error(`Verbotenes Schlüsselwort in Abfrage: ${match[0].toUpperCase()}`);
}

/** Rechte des angemeldeten Benutzers auf Datenbankebene. */
export const MY_PERMISSIONS_QUERY = "SELECT permission_name FROM sys.fn_my_permissions(NULL, 'DATABASE')";

/**
 * Anzahl eigener Objekte, auf die der Benutzer schreiben/ausführen/ändern darf – erfasst auch
 * Rechte, die nur auf Tabellen oder Schemas vergeben sind (fehlen in MY_PERMISSIONS_QUERY).
 * Wird nicht durch `assertReadOnlyQuery` geprüft, weil sie Rechtenamen als Text enthält.
 */
export const WRITABLE_OBJECTS_QUERY = `
  SELECT COUNT(*) AS writable
  FROM sys.objects AS o
  CROSS APPLY (VALUES (N'INSERT'), (N'UPDATE'), (N'DELETE'), (N'ALTER'), (N'EXECUTE')) AS p(name)
  WHERE o.is_ms_shipped = 0 AND o.type IN ('U', 'V', 'P', 'FN', 'IF', 'TF')
    AND HAS_PERMS_BY_NAME(QUOTENAME(SCHEMA_NAME(o.schema_id)) + N'.' + QUOTENAME(o.name), N'OBJECT', p.name) = 1`;

/** Leserechte können auch nur auf einzelnen Tabellen liegen – dann fehlt SELECT hier, das ist in Ordnung. */
const ALLOWED_PERMISSIONS = new Set(["CONNECT", "SELECT", "SHOWPLAN", "REFERENCES"]);

/**
 * Bricht ab, wenn der DB-Benutzer mehr als Leserechte hat (z. B. db_owner, sysadmin, INSERT, EXECUTE).
 * Lieber nicht synchronisieren als mit einem schreibfähigen Benutzer arbeiten.
 */
export function assertReadOnlyPermissions(permissions: string[]): void {
  const extra = permissions
    .map((p) => p.trim().toUpperCase())
    .filter((p) => !ALLOWED_PERMISSIONS.has(p) && !p.startsWith("VIEW "));
  if (extra.length > 0) {
    throw new Error(
      `Der WinWorker-DB-Benutzer hat Schreib- oder Verwaltungsrechte (${[...new Set(extra)].sort().join(", ")}). ` +
        "Sync abgebrochen. Nur einen Benutzer mit Leserechten verwenden (sql/readonly-login.sql).",
    );
  }
}

export function assertNoWritableObjects(writable: number): void {
  if (writable > 0) {
    throw new Error(
      `Der WinWorker-DB-Benutzer darf ${writable}-mal auf Tabellen/Prozeduren schreiben oder ausführen. ` +
        "Sync abgebrochen. Nur einen Benutzer mit Leserechten verwenden (sql/readonly-login.sql).",
    );
  }
}
