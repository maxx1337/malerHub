/**
 * Schutz gegen versehentliches Schreiben in WinWorker – zusätzlich zum Read-only-DB-Benutzer
 * (siehe ../sql/readonly-login.sql) und `ApplicationIntent=ReadOnly`.
 */

const FORBIDDEN_KEYWORDS =
  /\b(insert|update|delete|merge|exec|execute|drop|alter|create|truncate|grant|revoke|deny|into|declare|set|use|bulk|backup|restore|dbcc|shutdown|kill|waitfor|reconfigure|openrowset|openquery|opendatasource|sp_\w*|xp_\w*)\b/i;

/** Erlaubt genau eine SELECT-Abfrage (optional mit CTE), ohne Kommentare und ohne Mehrfachanweisungen. */
export function assertReadOnlyQuery(query: string): void {
  const q = query.trim();
  if (!/^(select|with)\b/i.test(q)) throw new Error("Nur SELECT-Abfragen sind erlaubt.");
  if (/;|--|\/\*/.test(q)) throw new Error("Keine Kommentare oder Mehrfachanweisungen in Abfragen.");
  const match = FORBIDDEN_KEYWORDS.exec(q);
  if (match) throw new Error(`Verbotenes Schlüsselwort in Abfrage: ${match[0].toUpperCase()}`);
}

/** Liefert die Datenbank-Rechte des angemeldeten Benutzers. */
export const MY_PERMISSIONS_QUERY = "SELECT permission_name FROM sys.fn_my_permissions(NULL, 'DATABASE')";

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
