import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormattedText } from "@/components/formatted-text";
import { hasFormatting, plainText, safeHref, typedHref } from "./markdown";

const html = (text: string) =>
  renderToStaticMarkup(createElement(FormattedText, { text })).replace(/ class="[^"]*"/g, "");

describe("FormattedText", () => {
  it("zeigt Fett, Kursiv, Zwischentitel und Listen", () => {
    expect(html("**Wichtig:** _bitte_ lesen")).toContain(
      "<p><strong>Wichtig:</strong> <em>bitte</em> lesen</p>",
    );
    // Die Karte hat schon h2: Zwischentitel liegen darunter.
    expect(html("## Lager")).toContain("<h3>Lager</h3>");
    expect(html("# Lager")).toContain("<h3>Lager</h3>");
    expect(html("- a\n- **b**")).toContain("<ul><li>a</li><li><strong>b</strong></li></ul>");
    expect(html("3. a\n4. b")).toContain('<ol start="3"><li>a</li><li>b</li></ol>');
  });

  it("alte Aushänge ohne Formatierung bleiben lesbar, nichts verschwindet", () => {
    expect(html("Zeile 1\nZeile 2\n\nAbsatz")).toContain("<p>Zeile 1\nZeile 2</p><p>Absatz</p>");
    // Unterstrichen mit Strichen: Trennlinie statt Überschrift.
    expect(html("Grüße\n---")).toContain("<p>Grüße</p><hr/>");
    // Eingerückt, spitze Klammern und Fußnoten sind normaler Text.
    expect(html("    eingerückt")).toContain("<p>eingerückt</p>");
    expect(html("<Name> eintragen")).toContain("&lt;Name&gt; eintragen");
    expect(html("[1]: siehe Aushang")).toContain("[1]: siehe Aushang");
    expect(html("5 * 3 * 2 am 24.12. und 1.1.")).toContain("<p>5 * 3 * 2 am 24.12. und 1.1.</p>");
  });

  it("führt kein HTML aus und lädt keine fremden Bilder", () => {
    const out = html(
      '<img src=x onerror="alert(1)">\n\n<script>alert(1)</script>\n\n![Plan](https://example.test/p.png)',
    );
    expect(out).not.toMatch(/<(img|script)/);
    // Der Verweis bleibt als Link erhalten.
    expect(out).toContain('href="https://example.test/p.png"');
    expect(out).toContain("Plan</a>");
  });

  it("verlinkt nur sichere Ziele, sonst bleibt der Text", () => {
    expect(html("[Plan](https://example.test/a)")).toContain(
      '<a href="https://example.test/a" target="_blank" rel="noopener noreferrer">Plan</a>',
    );
    expect(html("[Klick](javascript:alert(1))")).toContain("<p>Klick</p>");
    expect(html("[Plan](https://)")).not.toContain("<a");
  });

  it("übersteht absichtlich tief verschachtelten Text", () => {
    for (const text of [">".repeat(4000), "- ".repeat(2000), `${"**a _b ".repeat(500)}`, "[".repeat(4000)]) {
      expect(() => html(text)).not.toThrow();
      expect(() => plainText(text)).not.toThrow();
    }
  });
});

describe("safeHref", () => {
  it("ergänzt www. und Mailadressen, lehnt anderes ab", () => {
    expect(safeHref("www.example.test")).toBe("https://www.example.test/");
    expect(safeHref("buero@example.test")).toBe("mailto:buero@example.test");
    expect(safeHref("tel:+4930123")).toBe("tel:+4930123");
    for (const bad of [
      "JavaScript:alert(1)",
      "data:text/html,x",
      "/team",
      "//example.test",
      "https://",
      "",
    ]) {
      expect(safeHref(bad)).toBeNull();
    }
  });
});

describe("typedHref", () => {
  it("ergänzt https:// bei getippten Adressen", () => {
    expect(typedHref(" example.test/plan ")).toBe("https://example.test/plan");
    expect(typedHref("javascript:alert(1)")).toBeNull();
    expect(typedHref("Plan")).toBeNull();
  });
});

describe("plainText und hasFormatting", () => {
  it("lesbarer Text ohne Formatierungszeichen", () => {
    expect(plainText("## Lager\n\nAb **Montag** zu.\n\n- eins\n- [zwei](https://example.test)")).toBe(
      "Lager Ab Montag zu. eins zwei",
    );
  });
  it("erkennt, ob es etwas zu zeigen gibt", () => {
    expect(hasFormatting("Nur Text\nzwei Zeilen\n\nAbsatz")).toBe(false);
    expect(hasFormatting("**fett**")).toBe(true);
    expect(hasFormatting("- a")).toBe(true);
  });
});
