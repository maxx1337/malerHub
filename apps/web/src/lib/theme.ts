/** Darstellung: dem System folgen oder fest hell/dunkel (Cookie, damit der Server richtig rendert). */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "theme";
export const THEME_LABEL: Record<Theme, string> = {
  system: "Wie das Gerät",
  light: "Hell",
  dark: "Dunkel",
};

export function parseTheme(value: string | undefined): Theme {
  return THEMES.includes(value as Theme) ? (value as Theme) : "system";
}

/** Hintergrund (Token --bg) für die Statusleiste, je nach Darstellung. */
export const BG = { light: "#faf8f4", dark: "#171514" } as const;

export function themeColor(theme: Theme): { media?: string; color: string }[] {
  if (theme !== "system") return [{ color: BG[theme] }];
  return [
    { media: "(prefers-color-scheme: light)", color: BG.light },
    { media: "(prefers-color-scheme: dark)", color: BG.dark },
  ];
}
