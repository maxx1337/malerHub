import type { Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";

/**
 * Formatierter Text (ADR 0028): einfache Markdown-Teilmenge, gespeichert als normaler Text.
 * Abgeschaltet ist, was normalen Text verschwinden ließe oder überrascht: HTML, Codeblöcke
 * (Einrückung), Definitionen („[1]: …“) und Überschriften durch Unterstreichen („---“).
 */
const DISABLED = ["htmlFlow", "htmlText", "codeIndented", "codeFenced", "definition", "setextUnderline"];

/** Tiefer verschachtelte Teile entfallen (sonst könnte ein Text die Seite für alle lahmlegen). */
export const MAX_DEPTH = 20;

export function parseMarkdown(text: string): Root {
  return fromMarkdown(text, { extensions: [{ disable: { null: DISABLED } }] });
}

/** Erlaubtes Linkziel oder `null`. Nur Web, Mail und Telefon, nie Skripte oder Pfade in der App. */
export function safeHref(raw: string): string | null {
  const text = raw.trim();
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(text)) return `mailto:${text}`;
  try {
    const url = new URL(/^www\./i.test(text) ? `https://${text}` : text);
    return ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Adresse, wie jemand sie eintippt: „example.de/plan“ zählt als Webadresse. */
export const typedHref = (raw: string) =>
  safeHref(raw) ??
  (/^[^\s@/:]+\.[^\s@/:]+(?:\/\S*)?$/.test(raw.trim()) ? safeHref(`https://${raw.trim()}`) : null);

const BLOCKS = new Set(["paragraph", "heading", "thematicBreak"]);

function collect(node: Nodes, depth: number): string {
  if (depth > MAX_DEPTH) return "";
  if (node.type === "break") return " ";
  if (node.type === "image") return node.alt ?? "";
  if ("value" in node) return node.value;
  if (!("children" in node)) return "";
  const text = node.children.map((child) => collect(child, depth + 1)).join("");
  return BLOCKS.has(node.type) ? `${text} ` : text;
}

/** Nur der lesbare Text in einer Zeile, ohne Formatierungszeichen (z. B. Auszug in der Suche). */
export const plainText = (text: string) => collect(parseMarkdown(text), 0).replace(/\s+/g, " ").trim();

/** Enthält der Text sichtbare Formatierung? Reine Absätze brauchen keine Vorschau. */
export const hasFormatting = (text: string) =>
  parseMarkdown(text).children.some(
    (block) => block.type !== "paragraph" || block.children.some((c) => c.type !== "text"),
  );
