/**
 * Content-Security-Policy mit Nonce (docs/security.md). Skripte nur mit Nonce der Anfrage
 * (`strict-dynamic` lässt von dort nachgeladene Skripte zu), nie `'unsafe-inline'` für Skripte.
 * Styles: `'unsafe-inline'` bleibt, weil React `style`-Attribute rendert und die eigenständige
 * `public/offline.html` Inline-Styles hat; Skriptausführung ist damit nicht möglich.
 * In Dev braucht React `'unsafe-eval'` (Fehler-Overlay).
 */
export function buildCsp(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/** Zufälliger Nonce pro Anfrage (128 Bit, Base64). */
export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** Nonce aus der CSP der Anfrage (vom Proxy gesetzt), für Bibliotheken mit eigenen Inline-Skripten. */
export function nonceFromCsp(csp: string | null): string | undefined {
  return csp?.match(/'nonce-([A-Za-z0-9+/=]+)'/)?.[1];
}
