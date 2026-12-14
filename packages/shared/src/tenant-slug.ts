/**
 * Kürzel eines Betriebs (erscheint in Anmelde-Links, z. B. `/anmelden?betrieb=…`):
 * 2–40 Zeichen, Kleinbuchstaben, Ziffern, Bindestrich; nicht am Anfang/Ende.
 */
const TENANT_SLUG = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;

/** Belegt durch feste Seiten der Betreiber-Oberfläche (`/betreiber/<kürzel>`). */
const RESERVED = new Set(["anmelden", "einladung"]);

export function isValidTenantSlug(slug: string): boolean {
  return TENANT_SLUG.test(slug) && !RESERVED.has(slug);
}
