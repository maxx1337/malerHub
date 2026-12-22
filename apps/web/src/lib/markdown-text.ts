/** `10*20*5 cm` ist ein Maß, keine Kursivschrift: Sternchen zwischen Ziffern wörtlich nehmen. */
export const keepDimensions = (markdown: string) => markdown.replace(/(?<=\d)\*(?=\d)/g, "\\*");

/** Text ohne Formatzeichen, z. B. für Auszüge in der Suche. Anzeige mit Format: `FormattedText`. */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/^[ \t]*(?:#{1,6}|[-*+])[ \t]+/gm, "")
    .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, "$1")
    .replace(/(\*{1,3})(?=\S)([^*\n]*[^\s*])\1/g, (match, _marks, inner: string, at: number, all: string) => {
      const between = /\d/.test(all[at - 1] ?? "") && /^\d/.test(inner);
      return between ? match : inner;
    });
}
