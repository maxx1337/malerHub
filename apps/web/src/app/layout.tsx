import type { Metadata, Viewport } from "next";
import { PwaClient } from "@/components/pwa-client";
import "./globals.css";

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
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body className="min-h-dvh antialiased">
        <PwaClient />
        {children}
      </body>
    </html>
  );
}
