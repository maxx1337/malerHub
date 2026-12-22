import { describe, expect, it } from "vitest";
import { continueList, type Format, format } from "./markdown-edit";

/** `[` und `]` markieren die Auswahl, `|` den Cursor. */
function run(kind: Format, marked: string): string {
  const start = marked.search(/[«|]/);
  const value = marked.replace(/[«»|]/g, "");
  const end = marked.includes("»") ? marked.indexOf("»") - 1 : start;
  return show(format(kind, { value, start, end }));
}
function show(e: { value: string; start: number; end: number }): string {
  if (e.start === e.end) return `${e.value.slice(0, e.start)}|${e.value.slice(e.start)}`;
  return `${e.value.slice(0, e.start)}«${e.value.slice(e.start, e.end)}»${e.value.slice(e.end)}`;
}

describe("Fett und Kursiv", () => {
  it("umschließt die Auswahl ohne Leerzeichen am Rand und nimmt es wieder weg", () => {
    expect(run("bold", "Ab «Montag »zu")).toBe("Ab **«Montag»** zu");
    expect(run("bold", "Ab **«Montag»** zu")).toBe("Ab «Montag» zu");
    expect(run("bold", "Ab «**Montag**» zu")).toBe("Ab «Montag» zu");
    expect(run("italic", "Ab «Montag» zu")).toBe("Ab _«Montag»_ zu");
  });
  it("wirkt ohne Auswahl auf das Wort am Cursor, sonst auf neuen Text", () => {
    expect(run("bold", "Ab Mon|tag zu")).toBe("Ab **«Montag»** zu");
    expect(run("bold", "Ab |")).toBe("Ab **|**");
    expect(run("bold", "Ab **|**")).toBe("Ab |");
  });
  it("lässt sich verbinden und einzeln lösen", () => {
    expect(run("italic", "**«Montag»**")).toBe("**_«Montag»_**");
    expect(run("bold", "**_«Montag»_**")).toBe("_«Montag»_");
    expect(run("italic", "**_«Montag»_**")).toBe("**«Montag»**");
  });
  it("formatiert mehrere Zeilen einzeln, Listenzeichen bleiben außen", () => {
    expect(run("bold", "«- eins\n\n- zwei»")).toBe("«- **eins**\n\n- **zwei**»");
    expect(run("bold", "«- **eins**\n- **zwei**»")).toBe("«- eins\n- zwei»");
  });
});

describe("Zwischentitel und Listen", () => {
  it("setzt, wechselt und entfernt die Zeilenart", () => {
    expect(run("heading", "La|ger")).toBe("## La|ger");
    expect(run("heading", "## La|ger")).toBe("La|ger");
    expect(run("bullets", "«eins\nzwei»")).toBe("«- eins\n- zwei»");
    expect(run("numbers", "«- eins\n- zwei»")).toBe("«1. eins\n2. zwei»");
    expect(run("bullets", "|")).toBe("- |");
    expect(run("bullets", "|\n\neins")).toBe("- |\n\neins");
  });
  it("trennt die Liste vom folgenden Text, sonst gehört er zum letzten Punkt", () => {
    expect(run("bullets", "ei|ns\nDanach")).toBe("- ei|ns\n\nDanach");
    expect(run("bullets", "- eins\n- zw|ei")).toBe("- eins\n\nzw|ei");
  });
});

describe("Link", () => {
  it("fragt nach dem fehlenden Teil", () => {
    expect(run("link", "Siehe «Plan»")).toBe("Siehe [Plan](«https://»)");
    expect(run("link", "«https://example.test/a»")).toBe("[«Linktext»](https://example.test/a)");
    expect(run("link", "|")).toBe("[«Linktext»](https://)");
  });
});

describe("Liste mit Enter fortsetzen", () => {
  const enter = (marked: string) => {
    const at = marked.indexOf("|");
    const e = continueList(marked.replace("|", ""), at);
    return e && show(e);
  };
  it("neuer Punkt, weitergezählte Nummer, leerer Punkt beendet die Liste", () => {
    expect(enter("- eins|")).toBe("- eins\n- |");
    expect(enter("9. neun|")).toBe("9. neun\n10. |");
    expect(enter("- eins\n- |")).toBe("- eins\n\n|");
    expect(enter("Text|")).toBeNull();
    expect(enter("|- eins")).toBeNull();
  });
});
