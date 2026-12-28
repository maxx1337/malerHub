import type { Metadata, MetadataRoute } from "next";
import type { Brand } from "./brand";
import { BG } from "./theme";

/** Kopfdaten und Manifest aus dem Erscheinungsbild. Ohne eigene Werte wie der MalerHub-Standard. */

const DESCRIPTION = "Die App für Ihren Betrieb – Büro und Baustelle.";
export const MANIFEST_PATH = "/manifest.webmanifest";

export function brandMetadata(brand: Brand): Metadata {
  return {
    title: { default: brand.name, template: `%s – ${brand.name}` },
    description: DESCRIPTION,
    applicationName: brand.name,
    // Chrome holt das Manifest ohne Cookies: die Kennung des Betriebs steht deshalb in der Adresse.
    manifest: brand.publicId ? `${MANIFEST_PATH}?b=${brand.publicId}` : MANIFEST_PATH,
    icons: brand.icons
      ? {
          icon: [{ url: brand.icons["favicon-48.png"], sizes: "48x48", type: "image/png" }],
          apple: [{ url: brand.icons["apple-180.png"], sizes: "180x180", type: "image/png" }],
        }
      : {
          icon: [{ url: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" }],
          apple: [{ url: "/icons/apple-180.png", sizes: "180x180", type: "image/png" }],
        },
    // iPhone: als App vom Home-Bildschirm ohne Safari-Leisten.
    appleWebApp: { capable: true, title: brand.shortName, statusBarStyle: "default" },
    formatDetection: { telephone: false },
  };
}

/**
 * Web-App-Manifest: installierbar auf Android (Chrome), iPhone (Safari, „Zum Home-Bildschirm“) und am
 * Rechner (Chrome, Edge). Keine feste Ausrichtung: Tablets im Querformat und Desktop-Fenster nutzen
 * die breiten Ansichten. `launch_handler`: ein Tipp auf eine Benachrichtigung oder das Symbol holt das
 * offene App-Fenster nach vorn, statt ein zweites zu öffnen. `id` und `start_url` nie ändern, sonst
 * gilt eine bestehende Installation als andere App.
 */
export function brandManifest(brand: Brand): MetadataRoute.Manifest {
  // Eigene Dateien je Zweck: maskable mit Motiv in der sicheren Zone (80 %), Hintergrund vollflächig.
  const icons = ([192, 512] as const).flatMap((size) =>
    (["any", "maskable"] as const).map((purpose) => {
      const prefix = purpose === "any" ? "icon" : "maskable";
      const standard = purpose === "any" ? "icon" : "icon-maskable";
      return {
        src: brand.icons?.[`${prefix}-${size}.png`] ?? `/icons/${standard}-${size}.png`,
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose,
      };
    }),
  );
  return {
    id: "/",
    name: brand.name,
    short_name: brand.shortName,
    description: DESCRIPTION,
    lang: "de",
    start_url: "/",
    scope: "/",
    display: "standalone",
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    categories: ["business", "productivity"],
    background_color: BG.light,
    theme_color: BG.light,
    icons,
  };
}
