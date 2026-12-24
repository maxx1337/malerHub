import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildOverviewPdf, buildRecordPdf, buildSignatureListPdf, recordRows, signatureImage } from "./pdf";
import type { TrainingRow } from "./queries";
import { cleanSignature } from "./signature";

const font = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../../assets/fonts/${name}.ttf`, import.meta.url)));
const fonts = { regular: font("NotoSans-Regular"), bold: font("NotoSans-Bold") };

/** Weißes Feld wie aus dem Browser, wahlweise mit Strich. */
async function drawing(line: string, size = { width: 800, height: 300 }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}">
    <rect width="100%" height="100%" fill="#fff"/>${line}</svg>`;
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
const LINE = '<path d="M80 200 L300 60 L500 220" stroke="#111" stroke-width="5" fill="none"/>';

describe("Unterschriftsbild", () => {
  it("nimmt eine gezeichnete Linie an und erzeugt das Bild neu", async () => {
    const input = await drawing(LINE);
    const output = await cleanSignature(input);
    expect(output).not.toBeNull();
    expect(output).not.toBe(input);
    expect(signatureImage(output ?? "")).toMatchObject({ width: 800, height: 300 });
  });

  it("verkleinert große Bilder", async () => {
    const output = await cleanSignature(await drawing(LINE, { width: 1600, height: 600 }));
    expect(signatureImage(output ?? "")).toMatchObject({ width: 800, height: 300 });
  });

  it("lehnt leere Felder und kaputte Bilder ab", async () => {
    expect(await cleanSignature(await drawing(""))).toBeNull();
    expect(await cleanSignature("iVBORw0KGgoAAAAA")).toBeNull();
  });
});

type RecordData = Parameters<typeof recordRows>[0];
const record = (extra: Partial<RecordData> = {}): RecordData => ({
  id: "r",
  userId: "u",
  displayName: "Willi Werker",
  title: "Leitern",
  body: "## Prüfen\n\n- Leiter ansehen",
  kind: "quiz",
  passedAt: new Date("2026-12-01T10:00:00Z"),
  signedAt: new Date("2026-12-03T23:30:00Z"),
  signatureKind: "confirmed",
  signaturePng: null,
  paperRequired: false,
  paperFiledOn: null,
  cancelledAt: null,
  talkOn: "2026-12-02",
  instructorName: "Bea Büro",
  tenantName: "Muster Maler",
  ...extra,
});

describe("PDFs", () => {
  it("Nachweis nennt Person, Thema, Tage in deutscher Zeit und die unterweisende Person", () => {
    const rows = recordRows(record());
    expect(rows).toEqual([
      ["Name", "Willi Werker"],
      ["Thema", "Leitern"],
      ["Quiz bestanden am", "01.12.2026"],
      ["Gespräch am", "02.12.2026, unterwiesen durch Bea Büro"],
      ["Unterschrieben am", "04.12.2026"],
      ["Unterschrift", "In der App mit persönlicher Anmeldung bestätigt"],
    ]);
  });

  it("Papierliste und Storno stehen nur dabei, wenn es sie gibt", () => {
    const labels = recordRows(
      record({ paperRequired: true, cancelledAt: new Date("2026-12-10T10:00:00Z") }),
    ).map((r) => r[0]);
    expect(labels).toEqual(expect.arrayContaining(["Liste auf Papier", "Storniert am"]));
  });

  it("Nachweis enthält die gezeichnete Unterschrift als Bild", async () => {
    const signaturePng = await cleanSignature(await drawing(LINE));
    const base = { generatedOn: "2026-12-20", fonts };
    const drawn = await buildRecordPdf({ record: record({ signatureKind: "drawn", signaturePng }), ...base });
    const plain = await buildRecordPdf({ record: record(), ...base });
    expect(Buffer.from(drawn).includes("/Subtype /Image")).toBe(true);
    expect(Buffer.from(plain).includes("/Subtype /Image")).toBe(false);
  });

  it("Übersicht und Unterschriftenliste sind gültige PDFs, auch ohne Zeilen und mit langem Text", async () => {
    const base = { tenantName: "Muster Maler", generatedOn: "2026-12-20", fonts };
    const overview = await PDFDocument.load(await buildOverviewPdf({ ...base, rows: [] }));
    expect(overview.getPageCount()).toBe(1);
    const row = { displayName: "Willi Werker" } as TrainingRow;
    const list = await PDFDocument.load(
      await buildSignatureListPdf({
        ...base,
        title: "Leitern",
        body: "Leiter vor jeder Benutzung prüfen. ".repeat(200),
        rows: Array.from({ length: 30 }, () => row),
      }),
    );
    expect(list.getPageCount()).toBeGreaterThan(3);
  });
});
