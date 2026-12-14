import type { MetadataRoute } from "next";

/** Web-App-Manifest: installierbar auf Android (Chrome) und iPhone (Safari, „Zum Home-Bildschirm“). */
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
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Motiv liegt innerhalb der sicheren Zone (80 %), Hintergrund vollflächig.
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
