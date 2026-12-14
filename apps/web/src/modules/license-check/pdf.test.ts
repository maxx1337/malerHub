import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildReportPdf } from "./pdf";
import type { OverviewRow } from "./service";

const fontDir = new URL("../../../assets/fonts/", import.meta.url);

describe("PDF-Nachweis", () => {
  it("erzeugt ein PDF mit allen Fahrern, auch mit Sonderzeichen und über mehrere Seiten", async () => {
    const fonts = {
      regular: await readFile(new URL("NotoSans-Regular.ttf", fontDir)),
      bold: await readFile(new URL("NotoSans-Bold.ttf", fontDir)),
    };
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
});
