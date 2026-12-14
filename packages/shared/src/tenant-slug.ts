/**
 * Kürzel eines Betriebs (erscheint in Anmelde-Links, z. B. `/anmelden?betrieb=…`):
 * 2–40 Zeichen, Kleinbuchstaben, Ziffern, Bindestrich; nicht am Anfang/Ende.
 */
export const TENANT_SLUG = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;
