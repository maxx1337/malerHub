import type { NextConfig } from "next";

// Die Content-Security-Policy (mit Nonce pro Anfrage) setzt src/proxy.ts, siehe src/lib/csp.ts.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Kamera wird später für Führerscheinfotos gebraucht, Standort bewusst aus.
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(), microphone=()" },
];

// Dev über einen Tunnel (z. B. Cloudflare): Next lässt HMR-WebSocket und interne Dateien sonst nur
// von localhost zu, die Seite würde nie hydrieren. Host kommt aus APP_URL, nicht aus dem Code.
const appUrlHost = process.env.APP_URL ? URL.parse(process.env.APP_URL)?.hostname : undefined;
const isDev = process.env.NODE_ENV !== "production";

// Kennung dieses Builds: wird beim Bauen in Browser- und Servercode eingesetzt (`env`). Die App
// vergleicht sie mit `/api/version` und bietet nach einem Deployment das Neuladen an. Einmal pro
// Build-Prozess festgelegt (Unterprozesse erben sie über process.env).
process.env.MALERHUB_BUILD_ID ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const REPORT_FONTS = ["./assets/fonts/*.ttf"];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: { NEXT_PUBLIC_BUILD_ID: process.env.MALERHUB_BUILD_ID },
  ...(isDev && appUrlHost ? { allowedDevOrigins: [appUrlHost] } : {}),
  // Docker-Image (infra/web/Dockerfile) enthält nur den Server und die verfolgten Dateien.
  // `next start` (E2E) funktioniert weiter, warnt aber; im Image läuft `node server.js`.
  output: "standalone",
  // Schrift für die PDFs (wird zur Laufzeit gelesen).
  outputFileTracingIncludes: {
    "/fuehrerschein/nachweis": REPORT_FONTS,
    "/unterweisungen/nachweis": REPORT_FONTS,
    "/unterweisungen/nachweis/*": REPORT_FONTS,
    "/unterweisungen/liste/*": REPORT_FONTS,
  },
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
      // Lernpakete laufen in einem Rahmen der App (sonst nirgends), siehe `packageCsp`.
      { source: "/lernpaket/:path*", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
      // Service Worker nie aus dem HTTP-Cache: Updates kommen sofort an.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
};

export default nextConfig;
