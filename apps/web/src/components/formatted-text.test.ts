import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { markdownToText } from "@/lib/markdown-text";
import { FormattedText } from "./formatted-text";

/** HTML ohne Klassen, damit die Tests die Struktur prüfen. */
const html = (text: string) =>
  renderToStaticMarkup(createElement(FormattedText, { text }))
    .replace(/ class="[^"]*"/g, "")
    .replace(/^<div>|<\/div>$/g, "")
    .replace(/\n/g, "");

describe("FormattedText", () => {
  it("zeigt Überschrift, fett, kursiv und Listen", () => {
    expect(html("# Urlaub\n\n**Wichtig:** *bitte* lesen")).toBe(
      "<h3>Urlaub</h3><p><strong>Wichtig:</strong> <em>bitte</em> lesen</p>",
    );
    expect(html("- Farbe\n- Rollen")).toBe("<ul><li>Farbe</li><li>Rollen</li></ul>");
    expect(html("1. Farbe\n2. Rollen")).toBe('<ol><li value="1">Farbe</li><li value="2">Rollen</li></ol>');
  });

  it("macht Adressen zu Links, nur mit sicherem Ziel", () => {
    expect(html("Siehe https://example.test/a.")).toBe(
      '<p>Siehe <a href="https://example.test/a" target="_blank" rel="noopener noreferrer">https://example.test/a</a>.</p>',
    );
    expect(html("[Plan](https://example.test)")).toContain('href="https://example.test"');
    expect(html("[x](javascript:alert(1))")).not.toContain("href");
    expect(html("[x](/abmelden)")).not.toContain("href");
  });

  it("führt kein HTML aus und lädt keine fremden Bilder", () => {
    expect(html('<img src=x onerror="alert(1)"> <b>a</b>')).not.toMatch(/<(?:img|b)\b/);
    expect(html("![Foto](https://example.test/a.png)")).not.toContain("<img");
  });

  it("lässt bisherige einfache Texte, wie sie sind", () => {
    expect(html("Zeile 1\nZeile 2\n\nAbsatz")).toBe("<p>Zeile 1<br/>Zeile 2</p><p>Absatz</p>");
    expect(html("Vom 24.12. bis 1.1. zu")).toBe("<p>Vom 24.12. bis 1.1. zu</p>");
    // Ein Datum ist keine Liste, andere Nummern bleiben wie geschrieben.
    expect(html("24. Dezember: zu\n27. Dezember: zu")).toBe("<p>24. Dezember: zu<br/>27. Dezember: zu</p>");
    expect(html("- 1. Mai frei")).toBe("<ul><li>1. Mai frei</li></ul>");
    expect(html("24. und 25. zu\n27. offen")).toContain('<li value="27">offen</li>');
    expect(html("Platte 10*20*5 cm")).toBe("<p>Platte 10*20*5 cm</p>");
    expect(html("    eingerückt")).toBe("<p>eingerückt</p>");
    expect(html("Lager\n---")).toBe("<p>Lager</p><hr/>");
    expect(html("> 3 Eimer <Name>")).toBe("<p>&gt; 3 Eimer &lt;Name&gt;</p>");
  });
});

describe("markdownToText", () => {
  it("entfernt Formatzeichen, Maße bleiben", () => {
    expect(markdownToText("## Urlaub\n- **Büro** ist *zu*, [Plan](https://example.test)")).toBe(
      "Urlaub\nBüro ist zu, Plan",
    );
    expect(markdownToText("10*20*5 cm, 24. Dezember")).toBe("10*20*5 cm, 24. Dezember");
  });
});
