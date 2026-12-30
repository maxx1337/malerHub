import { CSPProvider } from "@base-ui/react/csp-provider";
import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { AccentStyle } from "@/components/accent-style";
import { PwaClient } from "@/components/pwa-client";
import { brandMetadata } from "@/lib/brand-meta";
import { nonceFromCsp } from "@/lib/csp";
import { parseTheme, THEME_COOKIE, themeColor } from "@/lib/theme";
import { currentBrand } from "@/server/brand";
import "./globals.css";

// Gut lesbar auch bei Sonne und kleinem Display (Braille Institute, OFL). Wird beim Bauen geladen und
// von der App selbst ausgeliefert: zur Laufzeit keine Anfrage an Google.
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin", "latin-ext"],
  variable: "--font-atkinson",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  return brandMetadata(await currentBrand());
}

export async function generateViewport(): Promise<Viewport> {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return {
    width: "device-width",
    initialScale: 1,
    // Bis an den Rand zeichnen; feste Leisten halten Abstand über env(safe-area-inset-*).
    viewportFit: "cover",
    // Farbe der Statusleiste passend zu hell/dunkel (Tokens --bg, „Mein Konto“ → Darstellung).
    themeColor: themeColor(theme),
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Alle Seiten pro Anfrage rendern: nur so setzt Next den Nonce der Content-Security-Policy
  // (src/proxy.ts) an seine Skripte. Vorab erzeugte Seiten hätten keinen Nonce und würden blockiert.
  await connection();
  // Base UI rendert einzelne Inline-Skripte/-Styles: mit dem Nonce der Anfrage (CSP ohne 'unsafe-inline').
  const nonce = nonceFromCsp((await headers()).get("content-security-policy"));
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="de" className={atkinson.variable} data-theme={theme === "system" ? undefined : theme}>
      <body className="min-h-dvh font-sans antialiased">
        <AccentStyle color={(await currentBrand()).accentColor} />
        <CSPProvider nonce={nonce}>
          <PwaClient />
          {children}
        </CSPProvider>
      </body>
    </html>
  );
}
