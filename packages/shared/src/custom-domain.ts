/**
 * Eigene Adresse eines Betriebs (ADR 0022), z. B. `app.betrieb.de` per CNAME auf die App.
 * Nur Hostnamen (keine Ports, kein Schema), klein geschrieben, mindestens zwei Labels,
 * ohne IP-Adressen und ohne Wildcards.
 */
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Normalisiert eine Eingabe zu einem gültigen Hostnamen; `null`, wenn ungültig. */
export function normalizeCustomDomain(input: string): string | null {
  const host = input.trim().toLowerCase().replace(/\.$/, "");
  if (host.length > 253) return null;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  // Oberste Ebene nie rein numerisch (schließt IPv4-Adressen aus).
  if (/^\d+$/.test(labels.at(-1) ?? "")) return null;
  return host;
}

/** Name des TXT-Eintrags, mit dem der Betrieb die Domain bestätigt. */
export function domainVerificationRecord(host: string): string {
  return `_malerhub-verify.${host}`;
}

/** Adresse der App unter einer eigenen Domain; Schema wie `appUrl` (lokal http, sonst https). */
export function customDomainUrl(appUrl: string, hostname: string): string {
  return `${new URL(appUrl).protocol}//${hostname}`;
}
