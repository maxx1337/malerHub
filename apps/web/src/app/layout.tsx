import { CSPProvider } from "@base-ui/react/csp-provider";
import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import { headers } from "next/headers";
import { connection } from "next/server";
import { PwaClient } from "@/components/pwa-client";
import { nonceFromCsp } from "@/lib/csp";
import "./globals.css";

// Gut lesbar auch bei Sonne und kleinem Display (Braille Institute, OFL). Wird beim Bauen geladen und
// von der App selbst ausgeliefert: zur Laufzeit keine Anfrage an Google.
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin", "latin-ext"],
  variable: "--font-atkinson",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MalerHub",
  description: "Die App für Ihren Betrieb – Büro und Baustelle.",
  applicationName: "MalerHub",
  // iPhone: als App vom Home-Bildschirm ohne Safari-Leisten (Manifest: app/manifest.ts).
  appleWebApp: { capable: true, title: "MalerHub", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Bis an den Rand zeichnen; feste Leisten halten Abstand über env(safe-area-inset-*).
  viewportFit: "cover",
  // Farbe der Statusleiste passend zu hell/dunkel (Tokens --bg).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf9f7" },
    { media: "(prefers-color-scheme: dark)", color: "#141312" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Alle Seiten pro Anfrage rendern: nur so setzt Next den Nonce der Content-Security-Policy
  // (src/proxy.ts) an seine Skripte. Vorab erzeugte Seiten hätten keinen Nonce und würden blockiert.
  await connection();
  // Base UI rendert einzelne Inline-Skripte/-Styles: mit dem Nonce der Anfrage (CSP ohne 'unsafe-inline').
  const nonce = nonceFromCsp((await headers()).get("content-security-policy"));
  return (
    <html lang="de" className={atkinson.variable}>
      <body className="min-h-dvh font-sans antialiased">
        <CSPProvider nonce={nonce}>
          <PwaClient />
          {children}
        </CSPProvider>
      </body>
    </html>
  );
}
