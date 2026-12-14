import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * Kurzlebige signierte URLs für Dateien, die die App selbst ausliefert (z. B. Führerscheinfotos).
 * Signiert wird `<Pfad>|<Ablauf>` mit HMAC-SHA256; der Schlüssel wird per HKDF aus dem App-Secret
 * abgeleitet (eigener Zweck, nicht der Cookie-Schlüssel selbst).
 */
export const SIGNED_URL_TTL_SECONDS = 120;

export function deriveUrlKey(appSecret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", appSecret, "malerhub", "signed-file-url-v1", 32));
}

const sign = (key: Buffer, path: string, expires: number) =>
  createHmac("sha256", key).update(`${path}|${expires}`).digest("base64url");

/** Hängt `exp` und `sig` an einen App-Pfad an. */
export function signPath(
  key: Buffer,
  path: string,
  now = Date.now(),
  ttlSeconds = SIGNED_URL_TTL_SECONDS,
): string {
  const expires = Math.floor(now / 1000) + ttlSeconds;
  return `${path}?exp=${expires}&sig=${sign(key, path, expires)}`;
}

/** Prüft Signatur und Ablauf (zeitkonstanter Vergleich). */
export function verifySignedPath(
  key: Buffer,
  path: string,
  params: URLSearchParams,
  now = Date.now(),
): boolean {
  const expires = Number(params.get("exp"));
  const given = params.get("sig") ?? "";
  if (!Number.isInteger(expires) || expires < Math.floor(now / 1000)) return false;
  const expected = Buffer.from(sign(key, path, expires));
  const actual = Buffer.from(given);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
