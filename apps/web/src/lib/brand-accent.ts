/**
 * Akzentfarbe je Betrieb (ADR 0034): aus einer frei gewählten Farbe entsteht je Darstellung ein lesbarer
 * Akzent für Knöpfe, Links, Fokus und Auswahl. Ohne eigene Farbe gelten die Tokens aus `globals.css`.
 * Statusfarben bleiben davon unberührt. Auch im Browser verwendbar (Vorschau).
 */
export const DEFAULT_ACCENT = "#a13e25";
/** Standard je Darstellung, gleich dem Token accent. */
export const DEFAULT_ACCENTS = { light: DEFAULT_ACCENT, dark: "#ffaa85" } as const;
export const ACCENT_RE = /^#[0-9a-f]{6}$/;
/** WCAG AA für Text. */
export const MIN_CONTRAST = 4.5;

export type ColorMode = "light" | "dark";

export interface AccentPalette {
  accent: string;
  hover: string;
  /** Text auf dem Akzent. */
  on: string;
  /** Getönte Fläche für Auswahl. */
  subtle: string;
}

/**
 * Flächen, auf denen der Akzent als Text oder Fokusrahmen steht. Gleich den Tokens bg, surface, sidebar
 * und surface-2 in `globals.css` (geprüft in `design-tokens.test.ts`).
 */
export const ACCENT_SURFACES = {
  light: { bg: "#faf8f4", surface: "#ffffff", sidebar: "#f6f1e8", "surface-2": "#f1ebe1" },
  dark: { bg: "#171514", surface: "#252220", sidebar: "#1d1a18", "surface-2": "#322d2a" },
} as const;

const MODES = {
  // `toward`: Richtung, in die nachgeregelt wird, bis der Kontrast reicht.
  light: { toward: "#000000", on: "#ffffff", tint: 0.12 },
  dark: { toward: "#ffffff", on: "#171514", tint: 0.2 },
} as const;

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

function mix(from: string, to: string, share: number): string {
  const target = channels(to);
  const mixed = channels(from).map((v, i) => Math.round(v * (1 - share) + (target[i] ?? 0) * share));
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Kontrastverhältnis nach WCAG 2.2. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05];
  return Math.max(x, y) / Math.min(x, y);
}

/** Akzent für eine Darstellung, mindestens AA auf allen Flächen, auf der Tönung und unter dem Knopftext. */
export function accentPalette(color: string, mode: ColorMode): AccentPalette {
  const { toward, on, tint } = MODES[mode];
  const surfaces = ACCENT_SURFACES[mode];
  const subtle = mix(surfaces.sidebar, color, tint);
  const against = [...Object.values(surfaces), subtle, on];
  let accent = color;
  for (let step = 1; step <= 100 && against.some((s) => contrast(accent, s) < MIN_CONTRAST); step++) {
    accent = mix(color, toward, step / 100);
  }
  return { accent, hover: mix(accent, toward, 0.2), on, subtle };
}

const declarations = (p: AccentPalette) =>
  `--accent:${p.accent};--accent-hover:${p.hover};--on-accent:${p.on};--accent-subtle:${p.subtle}`;

/**
 * CSS, das die Akzent-Tokens ersetzt. `html:root` ist spezifischer als `:root` in `globals.css`, die
 * Reihenfolge der Stylesheets ist damit egal. Nur geprüfte Hex-Werte, sonst kein CSS.
 */
export function accentCss(color: string | null): string | null {
  if (!color || !ACCENT_RE.test(color)) return null;
  const light = declarations(accentPalette(color, "light"));
  const dark = declarations(accentPalette(color, "dark"));
  return (
    `html:root{${light}}` +
    `@media (prefers-color-scheme:dark){html:root:not([data-theme="light"]){${dark}}}` +
    `html:root[data-theme="dark"]{${dark}}`
  );
}
