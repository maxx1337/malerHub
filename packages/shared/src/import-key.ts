import { createHash, randomBytes } from "node:crypto";

/**
 * API-Schlüssel der Import-API (ADR 0015): `mh_imp_` + 32 Zufallsbytes (base64url).
 * Gespeichert wird nur der SHA-256-Hash. Nur serverseitig/im Sync-Dienst verwenden.
 */
const KEY_PREFIX = "mh_imp_";
export const IMPORT_KEY_RE = /^mh_imp_[A-Za-z0-9_-]{43}$/;

export function isImportKeyFormat(key: string): boolean {
  return IMPORT_KEY_RE.test(key);
}

export function hashImportKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Neuer Schlüssel: nur einmal anzeigen; gespeichert werden Hash und Präfix (zum Wiedererkennen). */
export function generateImportKey(): { key: string; keyHash: string; keyPrefix: string } {
  const key = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, keyHash: hashImportKey(key), keyPrefix: key.slice(0, KEY_PREFIX.length + 6) };
}
