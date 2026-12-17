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

/**
 * Datenbankname als `[Name]`; nur Buchstaben (auch Umlaute), Ziffern, `_` und `-` (WinWorker-Schema mit frei
 * vergebenem Mandantennamen), damit nichts eingeschleust wird.
 */
function quotedDatabase(database: string): string {
  if (!/^[\p{L}\p{N}_-]+$/u.test(database)) throw new Error("Ungültiger Datenbankname.");
  return `[${database}]`;
}

/**
 * Rechte des angemeldeten Benutzers auf Datenbankebene. Mit dreiteiligem Namen wertet SQL Server die
 * Funktion im Kontext der genannten Datenbank aus (getestet), so lässt sich jede genutzte DB prüfen.
 */
export const myPermissionsQuery = (database: string) =>
  `SELECT permission_name FROM ${quotedDatabase(database)}.sys.fn_my_permissions(NULL, 'DATABASE')`;

/**
 * Anzahl eigener Objekte, auf die der Benutzer schreiben/ausführen/ändern darf – erfasst auch
 * Rechte, die nur auf Tabellen oder Schemas vergeben sind (fehlen in `myPermissionsQuery`).
 * Bewusst ohne Filter auf `is_ms_shipped`: WinWorker-DBs enthalten alte Hilfsprozeduren `dt_*`, die als
 * System-Objekt markiert sind und früher oft für alle ausführbar waren.
 * Wird nicht durch `assertReadOnlyQuery` geprüft, weil sie Rechtenamen als Text enthält.
 */
export function writableObjectsQuery(database: string): string {
  const db = quotedDatabase(database);
  return `
  SELECT COUNT(*) AS writable
  FROM ${db}.sys.objects AS o
  JOIN ${db}.sys.schemas AS s ON s.schema_id = o.schema_id
  CROSS APPLY (VALUES (N'INSERT'), (N'UPDATE'), (N'DELETE'), (N'ALTER'), (N'EXECUTE')) AS p(name)
  WHERE s.name <> N'sys' AND o.type IN ('U', 'V', 'P', 'FN', 'IF', 'TF')
    AND HAS_PERMS_BY_NAME(N'${db}.' + QUOTENAME(s.name) + N'.' + QUOTENAME(o.name), N'OBJECT', p.name) = 1`;
}

/** Leserechte können auch nur auf einzelnen Tabellen liegen – dann fehlt SELECT hier, das ist in Ordnung. */
const ABORT_HINT = "Sync abgebrochen. Nur einen Benutzer mit Leserechten verwenden (sql/readonly-login.sql).";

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
        ABORT_HINT,
    );
  }
}

export function assertNoWritableObjects(writable: number): void {
  if (writable > 0) {
    throw new Error(
      `Der WinWorker-DB-Benutzer darf ${writable}-mal auf Tabellen/Prozeduren schreiben oder ausführen. ` +
        ABORT_HINT,
    );
  }
}
