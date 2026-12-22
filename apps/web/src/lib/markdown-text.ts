const MONTH =
  "(?:Januar|Jan|Februar|Feb|März|Mrz|April|Apr|Mai|Juni|Jun|Juli|Jul|August|Aug|September|Sept|Sep|Oktober|Okt|November|Nov|Dezember|Dez)(?!\\p{L})";
const DATE = new RegExp(`(?<!\\d)(\\d{1,2})\\.(?=[ \\t]+${MONTH})`, "gu");

/** Nummer am Zeilenanfang, die eine Liste meint und kein Datum („24. Dezember“). */
export const LIST_NUMBER = new RegExp(`^\\d{1,9}[.)][ \\t]+(?!${MONTH})`, "u");

/** Maße (`10*20*5 cm`) und Datum („24. Dezember“) wörtlich nehmen, nicht als kursiv bzw. Liste. */
export const keepNumbers = (markdown: string) =>
  markdown.replace(/(?<=\d)\*(?=\d)/g, "\\*").replace(DATE, "$1\\.");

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
