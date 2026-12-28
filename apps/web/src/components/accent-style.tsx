import { accentCss } from "@/lib/brand-accent";

/** Ersetzt die Akzent-Tokens durch die Farbe des Betriebs (ADR 0034). Ohne eigene Farbe nichts. */
export function AccentStyle({ color }: { color: string | null }) {
  const css = accentCss(color);
  if (!css) return null;
  // biome-ignore lint/security/noDangerouslySetInnerHtml: nur geprüfte Hex-Werte (`accentCss`), React würde Anführungszeichen maskieren
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
