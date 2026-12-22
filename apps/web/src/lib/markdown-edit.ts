/**
 * Formatierungsknöpfe für ein Textfeld: reine Funktionen auf Text und Auswahl (lib/markdown.ts
 * beschreibt die Teilmenge). Nochmal drücken nimmt die Formatierung wieder weg.
 */
export interface TextEdit {
  value: string;
  /** Auswahl; `start === end` ist der Cursor. */
  start: number;
  end: number;
}
export type Format = "bold" | "italic" | "heading" | "bullets" | "numbers";

const LIST = /^\s*(?:[-*]|\d+\.)\s+/;
const LINE_PREFIX = /^\s*(?:(?:[-*]|\d+\.|#{1,6})\s+)?/;
const MARKS = { bold: "**", italic: "_" } as const;
const ANY_MARK = ["**", "_"];

const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);
/** Anfang der Zeile an dieser Stelle (`lastIndexOf` mit -1 fände einen Umbruch ganz vorn). */
const lineStart = (value: string, at: number) => value.slice(0, at).lastIndexOf("\n") + 1;
const splice = (value: string, start: number, end: number, text: string) =>
  value.slice(0, start) + text + value.slice(end);

export function format(kind: Format, edit: TextEdit): TextEdit {
  if (kind === "bold" || kind === "italic") return toggleMark(kind, edit);
  return toggleLines(kind, edit);
}

/** Auswahl ohne Leerraum am Rand, auf ganze Wörter und umgebende Zeichen (`**`, `_`) erweitert. */
function grow({ value, start, end }: TextEdit): { start: number; end: number } {
  while (start < end && /\s/.test(value[start] ?? "")) start++;
  while (end > start && /\s/.test(value[end - 1] ?? "")) end--;
  const empty = start === end;
  if (empty ? isWord(value[start]) || isWord(value[start - 1]) : isWord(value[start])) {
    while (isWord(value[start - 1])) start--;
  }
  if (empty ? isWord(value[end]) || isWord(value[end - 1]) : isWord(value[end - 1])) {
    while (isWord(value[end])) end++;
  }
  for (let found = true; found; ) {
    const mark = ANY_MARK.find(
      (m) => value.endsWith(m, start) && value.startsWith(m, end) && start >= m.length,
    );
    found = mark !== undefined;
    if (mark) {
      start -= mark.length;
      end += mark.length;
    }
  }
  return { start, end };
}

/** Zerlegt `**_Text_**` in Zeichen und Kern. */
function peel(text: string): { marks: Set<string>; core: string } {
  const marks = new Set<string>();
  let core = text;
  for (let found = true; found; ) {
    const mark = ANY_MARK.find(
      (m) => !marks.has(m) && core.length >= 2 * m.length && core.startsWith(m) && core.endsWith(m),
    );
    found = mark !== undefined;
    if (mark) {
      marks.add(mark);
      core = core.slice(mark.length, core.length - mark.length);
    }
  }
  return { marks, core };
}

function toggleMark(kind: "bold" | "italic", edit: TextEdit): TextEdit {
  const { value } = edit;
  const { start, end } = grow(edit);
  const mark = MARKS[kind];
  const lines = value
    .slice(start, end)
    .split("\n")
    .map((line) => {
      const prefix = LINE_PREFIX.exec(line)?.[0] ?? "";
      const text = line.slice(prefix.length);
      return { prefix, tail: /\s*$/.exec(text)?.[0] ?? "", ...peel(text.trimEnd()) };
    });
  const single = lines.length === 1;
  const filled = lines.filter((l) => single || l.core !== "");
  const remove = filled.every((l) => l.marks.has(mark));
  let coreStart = start;
  let coreEnd = start;
  const text = lines
    .map((l) => {
      if (!filled.includes(l)) return l.prefix + l.tail;
      if (remove) l.marks.delete(mark);
      else l.marks.add(mark);
      const open = ANY_MARK.filter((m) => l.marks.has(m));
      coreStart = start + l.prefix.length + open.join("").length;
      coreEnd = coreStart + l.core.length;
      return `${l.prefix}${open.join("")}${l.core}${open.reverse().join("")}${l.tail}`;
    })
    .join("\n");
  return {
    value: splice(value, start, end, text),
    start: single ? coreStart : start,
    end: single ? coreEnd : start + text.length,
  };
}

const LINE_KIND = { heading: /^\s*#{1,6}\s+/, bullets: /^\s*[-*]\s+/, numbers: /^\s*\d+\.\s+/ } as const;

function toggleLines(kind: keyof typeof LINE_KIND, { value, start, end }: TextEdit): TextEdit {
  const from = lineStart(value, start);
  const next = value.indexOf("\n", end);
  const to = next < 0 ? value.length : next;
  const lines = value.slice(from, to).split("\n");
  const single = lines.length === 1;
  const counts = (line: string) => single || line.trim() !== "";
  const remove = lines.filter(counts).every((line) => LINE_KIND[kind].test(line));
  let number = 0;
  const changed = lines.map((line) => {
    if (!counts(line)) return line;
    const text = line.replace(LINE_PREFIX, "");
    if (remove) return text;
    if (kind === "heading") return `## ${text}`;
    return kind === "bullets" ? `- ${text}` : `${++number}. ${text}`;
  });
  // Ohne Leerzeile gehört Text direkt nach einem Punkt noch zu diesem Punkt.
  const isList = !remove && kind !== "heading";
  const before = value.slice(0, from).split("\n").at(-2) ?? "";
  const after = value.slice(to + 1).split("\n")[0] ?? "";
  const lead = !isList && kind !== "heading" && LIST.test(before) ? "\n" : "";
  const trail = isList && after.trim() !== "" && !LIST.test(after) ? "\n" : "";
  const text = changed.join("\n");
  const at = from + lead.length;
  const result = splice(value, from, to, lead + text + trail);
  if (!single) return { value: result, start: at, end: at + text.length };
  const shift = lead.length + text.length - (to - from);
  return { value: result, start: Math.max(at, start + shift), end: Math.max(at, end + shift) };
}

/** Was der Link-Dialog bearbeitet: Stelle im Text, bisherige Werte, `existing` bei einem Link am Cursor. */
export interface LinkTarget {
  start: number;
  end: number;
  label: string;
  url: string;
  existing: boolean;
}

export function linkAt({ value, start, end }: TextEdit): LinkTarget {
  for (const match of value.matchAll(/\[((?:\\.|[^\]\\\n])*)\]\(([^)\s]*)\)/g)) {
    const to = match.index + match[0].length;
    if (match.index <= start && end <= to) {
      const label = (match[1] ?? "").replace(/\\(.)/g, "$1");
      return { start: match.index, end: to, label, url: match[2] ?? "", existing: true };
    }
  }
  const selected = value.slice(start, end);
  const text = selected.trim();
  const from = start + (selected.length - selected.trimStart().length);
  const isUrl = /^(?:https?:\/\/|www\.)\S+$/i.test(text);
  return {
    start: from,
    end: from + text.length,
    label: isUrl ? "" : text.replace(/\s+/g, " "),
    url: isUrl ? text : "",
    existing: false,
  };
}

/** Link einsetzen oder ändern; ohne Adresse bleibt nur der Text (Link entfernen). Cursor dahinter. */
export function setLink(value: string, at: LinkTarget, label: string, url: string | null): TextEdit {
  const clean = label.trim().replace(/\s+/g, " ");
  const text =
    url === null
      ? clean
      : `[${clean.replace(/[\\[\]]/g, "\\$&")}](${url.replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
  const cursor = at.start + text.length;
  return { value: splice(value, at.start, at.end, text), start: cursor, end: cursor };
}

/** Enter in einer Liste: nächster Punkt, bei leerem Punkt Ende der Liste. Sonst `null` (normales Enter). */
export function continueList(value: string, cursor: number): TextEdit | null {
  const from = lineStart(value, cursor);
  const [, indent = "", sign, number] = /^( *)(?:([-*])|(\d{1,6})\.) +/.exec(value.slice(from, cursor)) ?? [];
  if (!sign && !number) return null;
  const line = value.slice(from).split("\n")[0] ?? "";
  if (line.replace(LINE_PREFIX, "") === "") {
    const at = from + 1;
    return { value: splice(value, from, from + line.length, "\n"), start: at, end: at };
  }
  const text = `\n${indent}${sign ?? `${Number(number) + 1}.`} `;
  const at = cursor + text.length;
  return { value: splice(value, cursor, cursor, text), start: at, end: at };
}
