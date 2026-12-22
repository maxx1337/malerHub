import type { MetadataRoute } from "next";

/**
 * Web-App-Manifest: installierbar auf Android (Chrome), iPhone (Safari, „Zum Home-Bildschirm“) und am
 * Rechner (Chrome, Edge). Keine feste Ausrichtung: Tablets im Querformat und Desktop-Fenster nutzen
 * die breiten Ansichten. `launch_handler`: ein Tipp auf eine Benachrichtigung oder das Symbol holt das
 * offene App-Fenster nach vorn, statt ein zweites zu öffnen.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "MalerHub",
    short_name: "MalerHub",
    description: "Die App für Ihren Betrieb – Büro und Baustelle.",
    lang: "de",
    start_url: "/",
    scope: "/",
    display: "standalone",
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    categories: ["business", "productivity"],
    background_color: "#f5f7f9",
    theme_color: "#f5f7f9",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Eigene Dateien: Motiv innerhalb der sicheren Zone (80 %), Hintergrund vollflächig
      // (erzeugt mit `pnpm --filter @malerhub/web assets:icons`).
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
