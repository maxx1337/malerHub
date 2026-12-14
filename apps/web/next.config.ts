import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Strikte CSP. In Dev braucht Next/React 'unsafe-eval' für Fehler-Overlays.
// TODO(Strang 3/5): Nonce-basierte CSP für Inline-Skripte prüfen.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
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

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Kamera wird später für Führerscheinfotos gebraucht, Standort bewusst aus.
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Docker-Image (infra/web/Dockerfile) enthält nur den Server und die verfolgten Dateien.
  // `next start` (E2E) funktioniert weiter, warnt aber; im Image läuft `node server.js`.
  output: "standalone",
  // Schrift für den PDF-Nachweis (wird zur Laufzeit gelesen).
  outputFileTracingIncludes: { "/fuehrerschein/nachweis": ["./assets/fonts/*.ttf"] },
  // Das Image basiert auf Debian (glibc): musl-Varianten von sharp nicht mitnehmen.
  outputFileTracingExcludes: { "*": ["../../node_modules/.pnpm/@img+sharp-*linuxmusl*/**"] },
  transpilePackages: ["@malerhub/db", "@malerhub/shared"],
  serverExternalPackages: [
    "@electric-sql/pglite",
    "postgres",
    "pg-boss",
    "pg",
    "pdf-lib",
    "@pdf-lib/fontkit",
  ],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Service Worker nie aus dem HTTP-Cache: Updates kommen sofort an.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
};

export default nextConfig;
