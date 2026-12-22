import { describe, expect, it } from "vitest";
import { applyEdit, continueBullets, type TextEdit, toggleInline, toggleLines } from "./markdown-edit";

/** `|` markiert Anfang und Ende der Auswahl (einmal: nur die Schreibmarke). */
function run(marked: string, edit: (value: string, start: number, end: number) => TextEdit | null) {
  const start = marked.indexOf("|");
  const last = marked.lastIndexOf("|");
  const value = marked.replaceAll("|", "");
  const change = edit(value, start, last > start ? last - 1 : start);
  if (!change) return null;
  const text = applyEdit(value, change);
  const { selectFrom, selectTo } = change;
  return selectFrom === selectTo
    ? `${text.slice(0, selectFrom)}|${text.slice(selectFrom)}`
    : `${text.slice(0, selectFrom)}|${text.slice(selectFrom, selectTo)}|${text.slice(selectTo)}`;
}
const bold = (m: string) => run(m, (v, s, e) => toggleInline(v, s, e, "bold"));
const italic = (m: string) => run(m, (v, s, e) => toggleInline(v, s, e, "italic"));
const heading = (m: string) => run(m, (v, s, e) => toggleLines(v, s, e, "heading"));
const bullets = (m: string) => run(m, (v, s, e) => toggleLines(v, s, e, "bullets"));
const numbers = (m: string) => run(m, (v, s, e) => toggleLines(v, s, e, "numbers"));

describe("fett und kursiv", () => {
  it("setzt und entfernt, Auswahl bleibt auf dem Text", () => {
    expect(bold("Büro |zu| heute")).toBe("Büro **|zu|** heute");
    expect(bold("Büro **|zu|** heute")).toBe("Büro |zu| heute");
    expect(bold("Büro |**zu**| heute")).toBe("Büro |zu| heute");
    expect(italic("|zu|")).toBe("*|zu|*");
  });

  it("lässt Leerzeichen am Rand draußen", () => {
    expect(bold("Büro| zu |heute")).toBe("Büro **|zu|** heute");
  });

  it("kursiv und fett zusammen", () => {
    expect(italic("**|zu|**")).toBe("***|zu|***");
    expect(italic("***|zu|***")).toBe("**|zu|**");
    expect(bold("***|zu|***")).toBe("*|zu|*");
  });

  it("ohne Auswahl: Beispieltext zum Überschreiben", () => {
    expect(bold("Hallo |")).toBe("Hallo **|fetter Text|**");
  });

  it("mehrere Zeilen einzeln, Listenzeichen bleiben davor", () => {
    expect(bold("|- eins\n\n- zwei|")).toBe("|- **eins**\n\n- **zwei**|");
    expect(bold("|- **eins**\n- **zwei**|")).toBe("|- eins\n- zwei|");
  });
});

describe("mehrere formatierte Stellen in der Auswahl", () => {
  it("fasst sie zusammen, statt Sternchen übrig zu lassen", () => {
    expect(bold("|**Montag** und **Dienstag**|")).toBe("**|Montag und Dienstag|**");
    expect(italic("|*Montag* und *Dienstag*|")).toBe("*|Montag und Dienstag|*");
    expect(italic("|**Montag** und Platte 10*20|")).toBe("*|**Montag** und Platte 10*20|*");
    expect(italic("|Platte 5 * 3 m|")).toBe("*|Platte 5 * 3 m|*");
    expect(italic("|***Montag***|")).toBe("|**Montag**|");
  });
});

describe("Überschrift und Listen", () => {
  it("lässt ein Datum am Zeilenanfang stehen", () => {
    expect(heading("24. Dezember: zu|")).toBe("## 24. Dezember: zu|");
    expect(bullets("24. Dez. zu|")).toBe("- 24. Dez. zu|");
    expect(numbers("24. Dezember: zu|")).toBe("1. 24. Dezember: zu|");
  });

  it("wirkt auf die ganze Zeile und lässt sich zurücknehmen", () => {
    expect(heading("a\nUr|laub\nb")).toBe("a\n## Urlaub|\nb");
    expect(heading("## Ur|laub")).toBe("Urlaub|");
    expect(bullets("|")).toBe("- |");
  });

  it("wechselt die Art, statt Zeichen zu stapeln", () => {
    expect(bullets("|1. eins\n2. zwei|")).toBe("|- eins\n- zwei|");
    expect(numbers("|- eins\n- zwei|")).toBe("|1. eins\n2. zwei|");
  });

  it("Nummern zählen nach der Zeile davor weiter", () => {
    expect(numbers("1. eins\nzwei|")).toBe("1. eins\n2. zwei|");
    expect(numbers("24. Dezember: zu\nLeitern|")).toBe("24. Dezember: zu\n1. Leitern|");
  });
});

describe("Enter in der Aufzählung", () => {
  const enter = (m: string) => run(m, continueBullets);
  it("beginnt den nächsten Punkt, leerer Punkt beendet die Liste", () => {
    expect(enter("- eins|")).toBe("- eins\n- |");
    expect(enter("- eins\n- |")).toBe("- eins\n|");
  });
  it("greift bei normalem Text und Nummern (Datum) nicht ein", () => {
    expect(enter("eins|")).toBeNull();
    expect(enter("24. Dezember|")).toBeNull();
    expect(enter("|- eins")).toBeNull();
  });
});
