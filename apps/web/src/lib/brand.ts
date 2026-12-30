/**
 * Erscheinungsbild eines Betriebs für Oberfläche, Manifest und PDF. Ohne eigene Angaben gilt der
 * MalerHub-Standard. Auch im Browser verwendbar (keine Server-Abhängigkeiten).
 */
export const DEFAULT_BRAND_NAME = "MalerHub";
export const DEFAULT_ICON_BACKGROUND = "#ffffff";
export const DISPLAY_NAME_MAX = 40;
export const SHORT_NAME_MAX = 12;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const ICON_MIN_SIDE = 512;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/** Aus einem Symbol erzeugte Dateien. */
export const ICON_FILES = [
  "icon-192.png",
  "icon-512.png",
  "maskable-192.png",
  "maskable-512.png",
  "apple-180.png",
  "favicon-48.png",
] as const;
export type IconFile = (typeof ICON_FILES)[number];
export const LOGO_FILE = "logo.png";

export interface Brand {
  name: string;
  shortName: string;
  /** Nur mit eigenem Erscheinungsbild: Kennung in öffentlichen Adressen. */
  publicId: string | null;
  iconBackground: string;
  /** Eigene Akzentfarbe, `null`: MalerHub-Standard (`lib/brand-accent.ts`). */
  accentColor: string | null;
  /** `null`: MalerHub-Symbol, falls auch kein eigener Name gesetzt ist, sonst Initialen. */
  icons: Record<IconFile, string> | null;
  logo: { src: string; width: number; height: number } | null;
  /** Eigener Name gesetzt: dann kein MalerHub-Zeichen neben dem Namen. */
  custom: boolean;
}

export interface BrandSource {
  publicId: string;
  displayName: string | null;
  shortName: string | null;
  iconBackground: string;
  accentColor: string | null;
  iconVersion: string | null;
  logoVersion: string | null;
  logoWidth: number | null;
  logoHeight: number | null;
}

export function brandingUrl(publicId: string, version: string, file: string): string {
  return `/api/branding/${publicId}/${version}/${file}`;
}

export function toBrand(row: BrandSource | null | undefined): Brand {
  const version = row?.iconVersion;
  return {
    name: row?.displayName ?? DEFAULT_BRAND_NAME,
    shortName: row?.shortName ?? DEFAULT_BRAND_NAME,
    publicId: row?.publicId ?? null,
    iconBackground: row?.iconBackground ?? DEFAULT_ICON_BACKGROUND,
    accentColor: row?.accentColor ?? null,
    icons:
      row && version
        ? (Object.fromEntries(
            ICON_FILES.map((file) => [file, brandingUrl(row.publicId, version, file)]),
          ) as Record<IconFile, string>)
        : null,
    logo:
      row?.logoVersion && row.logoWidth && row.logoHeight
        ? {
            src: brandingUrl(row.publicId, row.logoVersion, LOGO_FILE),
            width: row.logoWidth,
            height: row.logoHeight,
          }
        : null,
    custom: Boolean(row?.displayName),
  };
}
