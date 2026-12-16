import { readFile } from "node:fs/promises";
import fontkit from "@pdf-lib/fontkit";
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildReportPdf } from "./pdf";
import type { OverviewRow } from "./service";

const fontDir = new URL("../../../assets/fonts/", import.meta.url);

describe("PDF-Nachweis", () => {
  it("erzeugt ein PDF mit allen Fahrern, auch mit Sonderzeichen und über mehrere Seiten", async () => {
    const fonts = await loadFonts();
    const row: OverviewRow = {
      userId: "u",
      displayName: "Łukasz Şahin-Müller",
      active: true,
      requiredClasses: ["B", "BE"],
      state: "approved",
      openCheckId: null,
      openSince: null,
      latestApproved: {
        checkedOn: "2026-03-01",
        reviewerName: "Bea Büro",
        licenseClasses: ["B"],
        licenseExpiresOn: null,
      },
      expiresSoon: false,
      missingClasses: ["BE"],
    };
    const pdf = await buildReportPdf({
      tenantName: "Muster Malerbetrieb GmbH (Test)",
      generatedOn: "2026-03-02",
      intervalMonths: 6,
      rows: Array.from({ length: 40 }, () => row),
      fonts,
    });
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getTitle()).toBe("Nachweis Führerscheinkontrolle");
  });

  it("bettet lesbare Schriften ein (alle Zeichen haben Umrisse)", async () => {
    const pdf = await buildReportPdf({
      tenantName: "Muster Malerbetrieb GmbH (Test)",
      generatedOn: "2026-03-02",
      intervalMonths: 6,
      rows: [],
      fonts: await loadFonts(),
    });
    const doc = await PDFDocument.load(pdf);
    const fonts = embeddedFonts(doc);
    expect(fonts).toHaveLength(2);
    for (const font of fonts) {
      // Deutsch, Latin-1, Latin Extended-A (Namen) und Satzzeichen aus Tabelle und Kopfzeile.
      for (const char of "Nachweis Führerscheinkontrolle ÄÖÜäöüß ŁłŞşĆćŽžŐő 16.12.2026 · – … „“") {
        if (char === " ") continue;
        // Wirft bei kaputter Teilmenge (fehlende cmap/glyf) oder liefert leere Umrisse.
        expect(font.layout(char).glyphs[0]?.path.toSVG() ?? "").not.toBe("");
      }
    }
  });

  it("bleibt klein: Schriften auf lateinische Zeichen zugeschnitten", async () => {
    const pdf = await buildReportPdf({
      tenantName: "Muster Malerbetrieb GmbH (Test)",
      generatedOn: "2026-03-02",
      intervalMonths: 6,
      rows: [],
      fonts: await loadFonts(),
    });
    // Volle Noto Sans (Kyrillisch, Griechisch, Vietnamesisch …) ergab ca. 490 kB.
    expect(pdf.byteLength).toBeLessThan(150_000);
  });
});

async function loadFonts() {
  return {
    regular: await readFile(new URL("NotoSans-Regular.ttf", fontDir)),
    bold: await readFile(new URL("NotoSans-Bold.ttf", fontDir)),
  };
}

function embeddedFonts(doc: PDFDocument) {
  const fonts = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    if (obj.get(PDFName.of("Type")) !== PDFName.of("FontDescriptor")) continue;
    const file = doc.context.lookup(obj.get(PDFName.of("FontFile2")));
    if (!(file instanceof PDFRawStream)) continue;
    fonts.push(fontkit.create(decodePDFRawStream(file).decode()));
  }
  return fonts;
}
