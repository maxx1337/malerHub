/**
 * Logik des Formulars „Verwaltung > Betrieb“ im Browser: Vorbelegung, Prüfung der Bilder vor dem
 * Senden, Ausschnitt-Vorschau und die Felder für `POST /api/betrieb`.
 */
import {
  DEFAULT_BRAND_NAME,
  DEFAULT_ICON_BACKGROUND,
  DISPLAY_NAME_MAX,
  ICON_MIN_SIDE,
  IMAGE_MAX_BYTES,
  IMAGE_TYPES,
  SHORT_NAME_MAX,
} from "./brand";
import { ACCENT_RE, DEFAULT_ACCENT } from "./brand-accent";

export interface BrandingValues {
  displayName: string;
  shortName: string;
  iconBackground: string;
  /** Hex-Wert wie eingegeben; leer: MalerHub-Standard. */
  accentColor: string;
  address: string;
  phone: string;
  email: string;
}

/** Gespeicherte Werte; `null` oder fehlend heißt: noch nichts eingetragen. */
export type SavedBranding = { [K in keyof BrandingValues]?: string | null };

/** Vorschlag für den Kurznamen: der ganze Name, sonst sein erstes Wort, höchstens 12 Zeichen. */
function shortNameFrom(name: string): string {
  if (name.length <= SHORT_NAME_MAX) return name;
  return (name.split(/\s+/)[0] ?? "").slice(0, SHORT_NAME_MAX);
}

export function initialValues(saved: SavedBranding | null, tenantName: string): BrandingValues {
  const fallback = tenantName.trim().slice(0, DISPLAY_NAME_MAX).trim() || DEFAULT_BRAND_NAME;
  const displayName = saved?.displayName ?? fallback;
  return {
    displayName,
    shortName: saved?.shortName ?? shortNameFrom(displayName),
    iconBackground: saved?.iconBackground ?? DEFAULT_ICON_BACKGROUND,
    accentColor: saved?.accentColor ?? "",
    address: saved?.address ?? "",
    phone: saved?.phone ?? "",
    email: saved?.email ?? "",
  };
}

export type ImageProblem = "too_large" | "format" | "too_small";

export const IMAGE_PROBLEM_TEXT: Record<ImageProblem, string> = {
  too_large: "Die Datei ist zu groß. Wählen Sie eine Datei mit höchstens 5 MB.",
  format: "Dieses Format wird nicht unterstützt. Wählen Sie PNG, JPEG oder WebP.",
  too_small: `Das Bild ist zu klein. Wählen Sie ein Bild mit mindestens ${ICON_MIN_SIDE} Pixeln je Seite.`,
};

/** Format und Größe, vor dem Laden der Datei. */
export function checkImageFile(file: { type: string; size: number }): ImageProblem | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return "format";
  return file.size > IMAGE_MAX_BYTES ? "too_large" : null;
}

/** Mindestgröße des Symbols (sichtbare Maße, nach EXIF-Drehung). */
export function checkIconSize(width: number, height: number): ImageProblem | null {
  return Math.min(width, height) < ICON_MIN_SIDE ? "too_small" : null;
}

/** Wie `Crop` in `server/branding-images.ts`. */
export interface Crop {
  zoom: number;
  x: number;
  y: number;
}

export const FULL_CROP: Crop = { zoom: 1, x: 0.5, y: 0.5 };

/** Höchste Vergrößerung: der Ausschnitt behält mindestens 256 Pixel, höchstens vierfach. */
export function maxZoom(width: number, height: number): number {
  return Math.min(4, Math.max(1, Math.min(width, height) / 256));
}

/**
 * Quadrat in Bildpunkten. Muss exakt wie `iconSource` auf dem Server rechnen (Test
 * `branding-form.test.ts`), sonst zeigt die Vorschau etwas anderes als das gespeicherte Symbol.
 */
export function cropRect(width: number, height: number, crop: Crop) {
  const side = Math.max(1, Math.round(Math.min(width, height) / Math.max(1, crop.zoom)));
  const offset = (space: number, at: number) => Math.round(space * Math.min(1, Math.max(0, at)));
  return { left: offset(width - side, crop.x), top: offset(height - side, crop.y), side };
}

/** Vorgemerktes Bild: eine neue Datei, Entfernen oder (`null`) unverändert. */
export type ImageChange<T> = T | "remove" | null;

export interface BrandingDraft {
  values: BrandingValues;
  icon: ImageChange<{ file: Blob; crop: Crop }>;
  logo: ImageChange<{ file: Blob }>;
  /** Auf Standard zurücksetzen; der Server verwirft dann Namen, Farbe und Bilder. */
  reset: boolean;
}

/** Felder, wie `app/api/betrieb/route.ts` sie liest. */
export function brandingFormData({ values, icon, logo, reset }: BrandingDraft): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  form.set("accentColor", savedAccent(values.accentColor));
  if (reset) {
    form.set("reset", "1");
    return form;
  }
  if (icon === "remove") form.set("icon", "remove");
  else if (icon) {
    form.set("icon", icon.file);
    form.set("zoom", String(icon.crop.zoom));
    form.set("cropX", String(icon.crop.x));
    form.set("cropY", String(icon.crop.y));
  }
  if (logo === "remove") form.set("logo", "remove");
  else if (logo) form.set("logo", logo.file);
  return form;
}

export type FieldErrors = Partial<Record<keyof BrandingValues, string>>;

export const FIELD_ERROR_TEXT: Record<keyof BrandingValues, string> = {
  displayName: "Geben Sie einen Anzeigenamen ein.",
  shortName: "Geben Sie einen Kurznamen ein.",
  iconBackground: "Wählen Sie eine Hintergrundfarbe.",
  accentColor: "Geben Sie die Farbe als # mit 6 Zeichen ein, zum Beispiel #a13e25.",
  address: "Die Anschrift ist zu lang.",
  phone: "Die Telefonnummer ist zu lang.",
  email: "Geben Sie eine gültige E-Mail-Adresse ein.",
};

/** Farbwert aus dem Textfeld: `#` ergänzen, klein schreiben. `null`: keine gültige Farbe. */
export function parseHexColor(value: string): string | null {
  const hex = value.trim().toLowerCase().replace(/^#?/, "#");
  return ACCENT_RE.test(hex) ? hex : null;
}

/** Wert, wie ihn der Server ablegt: Standardfarbe und leeres Feld sind beide „keine eigene Farbe“. */
export function savedAccent(value: string): string {
  const hex = parseHexColor(value);
  return hex === DEFAULT_ACCENT ? "" : (hex ?? "");
}

/** Pflichtfelder und Farbwert vor dem Senden. Beim Zurücksetzen werden die Namen verworfen. */
export function requiredErrors(values: BrandingValues, reset: boolean): FieldErrors {
  const errors: FieldErrors = {};
  if (reset) return errors;
  if (!values.displayName.trim()) errors.displayName = FIELD_ERROR_TEXT.displayName;
  if (!values.shortName.trim()) errors.shortName = FIELD_ERROR_TEXT.shortName;
  if (values.accentColor.trim() && !parseHexColor(values.accentColor)) {
    errors.accentColor = FIELD_ERROR_TEXT.accentColor;
  }
  return errors;
}
