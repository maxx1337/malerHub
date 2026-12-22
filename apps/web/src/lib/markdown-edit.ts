/**
 * Formatieren im Textfeld: reine Funktionen, die eine Ersetzung beschreiben. Das Feld führt sie aus
 * (`FormattedTextarea`), damit „Rückgängig“ des Browsers weiter funktioniert.
 */
export interface TextEdit {
  /** Ersetzter Bereich im bisherigen Text. */
  from: number;
  to: number;
  insert: string;
  /** Auswahl danach (Positionen im neuen Text). */
  selectFrom: number;
  selectTo: number;
}

export type InlineFormat = "bold" | "italic";
export type LineFormat = "heading" | "bullets" | "numbers";

const MARKS = { bold: "**", italic: "*" } as const;
const PLACEHOLDER = { bold: "fetter Text", italic: "kursiver Text" } as const;
/** Zeichen am Zeilenanfang, die nicht zum formatierten Text gehören. */
const LINE_MARK = /^[ \t]*(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+/;
const OWN_MARK = {
  heading: /^#{1,6}[ \t]+/,
  bullets: /^[-*+][ \t]+/,
  numbers: /^\d{1,9}[.)][ \t]+/,
} as const;

const starsBefore = (text: string) => /\**$/.exec(text)?.[0].length ?? 0;
const starsAfter = (text: string) => /^\**/.exec(text)?.[0].length ?? 0;
/** 1 = kursiv, 2 = fett, 3 = beides. */
const has = (format: InlineFormat, stars: number) => (format === "bold" ? stars >= 2 : stars % 2 === 1);

/** Fett oder kursiv um die Auswahl setzen, bei schon formatierter Auswahl wieder entfernen. */
export function toggleInline(value: string, start: number, end: number, format: InlineFormat): TextEdit {
  const mark = MARKS[format];
  const n = mark.length;
  const selected = value.slice(start, end);
  if (selected.trim() === "") {
    const insert = `${mark}${PLACEHOLDER[format]}${mark}`;
    return { from: end, to: end, insert, selectFrom: end + n, selectTo: end + insert.length - n };
  }
  // Leerzeichen am Rand gehören nicht dazu: `** so **` wäre kein Fett.
  const from = start + (selected.length - selected.trimStart().length);
  const to = end - (selected.length - selected.trimEnd().length);
  const text = value.slice(from, to);
  const outside = Math.min(starsBefore(value.slice(0, from)), starsAfter(value.slice(to)));
  if (has(format, outside)) {
    return { from: from - n, to: to + n, insert: text, selectFrom: from - n, selectTo: to - n };
  }
  // Je Zeile, denn Formatierungen reichen nicht über Absätze oder Listenpunkte.
  const lines = text.split("\n").map((line) => {
    const lead = LINE_MARK.exec(line)?.[0] ?? "";
    const rest = line.slice(lead.length);
    const body = rest.trim();
    const inside = Math.min(starsAfter(body), starsBefore(body));
    return { lead, rest, body, formatted: body.length > 2 * n && has(format, inside) };
  });
  const remove = lines.every((l) => l.body === "" || l.formatted);
  const insert = lines
    .map(({ lead, rest, body, formatted }) => {
      if (body === "") return lead + rest;
      if (remove) return lead + body.slice(n, -n);
      return formatted ? lead + body : `${lead}${mark}${body}${mark}`;
    })
    .join("\n");
  const single = lines.length === 1 && !remove ? (lines[0]?.lead.length ?? 0) + n : 0;
  return { from, to, insert, selectFrom: from + single, selectTo: from + insert.length - (single ? n : 0) };
}

/** Zeilen der Auswahl zu Überschrift oder Liste machen, bei schon passenden Zeilen wieder normal. */
export function toggleLines(value: string, start: number, end: number, format: LineFormat): TextEdit {
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const next = value.indexOf("\n", end > start && value[end - 1] === "\n" ? end - 1 : end);
  const to = next < 0 ? value.length : next;
  const lines = value.slice(from, to).split("\n");
  const filled = lines.filter((l) => l.trim() !== "");
  const remove = filled.length > 0 && filled.every((l) => OWN_MARK[format].test(l));
  const previous = /(?:^|\n)(\d{1,9})[.)][ \t][^\n]*\n$/.exec(value.slice(0, from));
  let number = previous ? Number(previous[1]) : 0;
  const mark = () => {
    if (format === "heading") return "## ";
    if (format === "bullets") return "- ";
    number += 1;
    return `${number}. `;
  };
  const insert = lines
    .map((line) => {
      if (line.trim() === "" && lines.length > 1) return line;
      const plain = line.replace(LINE_MARK, "");
      return remove ? plain : mark() + plain;
    })
    .join("\n");
  const after = from + insert.length;
  return { from, to, insert, selectFrom: start === end ? after : from, selectTo: after };
}

/**
 * Enter in einer Aufzählung: nächster Punkt, bei leerem Punkt Ende der Liste. Nummern nicht, sonst
 * würde aus „24. Dezember“ in der nächsten Zeile ungefragt „25.“.
 */
export function continueBullets(value: string, start: number, end: number): TextEdit | null {
  if (start !== end) return null;
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const mark = /^[ \t]*[-*+][ \t]+/.exec(value.slice(lineStart, start))?.[0];
  if (!mark) return null;
  const lineEnd = value.indexOf("\n", start);
  const line = value.slice(lineStart, lineEnd < 0 ? value.length : lineEnd);
  if (line.slice(mark.length).trim() === "") {
    return { from: lineStart, to: start, insert: "", selectFrom: lineStart, selectTo: lineStart };
  }
  const caret = start + 1 + mark.length;
  return { from: start, to: start, insert: `\n${mark}`, selectFrom: caret, selectTo: caret };
}

export const applyEdit = (value: string, edit: TextEdit) =>
  value.slice(0, edit.from) + edit.insert + value.slice(edit.to);
