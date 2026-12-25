import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  buildTableReport,
  IMAGE_ROW_HEIGHT,
  layoutReport,
  MARGIN,
  type Measure,
  PAGE,
  type ReportOp,
  wrap,
} from "./report-pdf";

const srcDir = fileURLToPath(new URL("..", import.meta.url));
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts") ? [path] : [];
  });

it("PDFs entstehen nur über den Baustein server/report-pdf.ts", () => {
  const own = sources(srcDir)
    .filter((f) => !f.endsWith(join("server", "report-pdf.ts")))
    .filter((f) => readFileSync(f, "utf8").includes("PDFDocument.create"));
  expect(own.map((f) => relative(srcDir, f))).toEqual([]);
});

// Feste Zeichenbreite statt echter Schrift: reicht, um Positionen zu prüfen.
const measure: Measure = (text, size) => text.length * size * 0.5;

const input = (rows: number) => ({
  title: "Bericht",
  subtitle: "Betrieb · Stand 17.12.2026",
  columns: [
    { title: "Name", width: 200 },
    { title: "Status", width: 120 },
  ],
  rows: Array.from({ length: rows }, (_, i) => [`Person ${i + 1}`, "geprüft"]),
  emptyText: "Keine Einträge.",
  footnote: "Hinweis zum Datenschutz.",
});

const texts = (ops: ReportOp[]) => ops.filter((o) => o.kind === "text").map((o) => o.text);

describe("PDF-Bericht: Aufbau", () => {
  it("Seitenzahl „Seite X von Y“ auf jeder Seite, rechtsbündig am rechten Rand", () => {
    const pages = layoutReport(input(40), measure);
    expect(pages).toHaveLength(2);
    pages.forEach((ops, i) => {
      const label = ops.find((o) => o.kind === "text" && o.text === `Seite ${i + 1} von 2`);
      expect(label?.kind).toBe("text");
      if (label?.kind !== "text") return;
      expect(label.x + measure(label.text, label.size, false)).toBeCloseTo(PAGE[0] - MARGIN);
      expect(label.y).toBeLessThan(MARGIN);
    });
  });

  it("Hinweis im Fuß links, ohne in die Seitenzahl zu laufen", () => {
    const long = { ...input(1), footnote: "x".repeat(500) };
    const [ops = []] = layoutReport(long, measure);
    const foot = ops.find((o) => o.kind === "text" && o.text.startsWith("xxx"));
    const label = ops.find((o) => o.kind === "text" && o.text.startsWith("Seite"));
    if (foot?.kind !== "text" || label?.kind !== "text") throw new Error("Fuß fehlt");
    expect(foot.x).toBe(MARGIN);
    expect(foot.x + measure(foot.text, foot.size, false)).toBeLessThan(label.x);
  });

  it("Tabellenkopf auf jeder Seite, Titel nur auf der ersten", () => {
    const pages = layoutReport(input(40), measure);
    for (const ops of pages) expect(texts(ops)).toEqual(expect.arrayContaining(["Name", "Status"]));
    expect(texts(pages[0] ?? [])).toContain("Bericht");
    expect(texts(pages[1] ?? [])).not.toContain("Bericht");
  });

  it("jede zweite Zeile hinterlegt", () => {
    const [ops = []] = layoutReport(input(6), measure);
    expect(ops.filter((o) => o.kind === "stripe")).toHaveLength(3);
  });

  it("ohne Zeilen: Hinweistext statt leerer Tabelle", () => {
    const [ops = []] = layoutReport(input(0), measure);
    expect(texts(ops)).toContain("Keine Einträge.");
    expect(texts(ops)).toContain("Seite 1 von 1");
  });
});

describe("PDF-Bericht: Briefkopf", () => {
  const letterhead = {
    name: "Farbkiebitz Malerbetrieb",
    lines: ["Pinselweg 8, 12345 Musterstadt", "030 23125 418"],
    logo: { data: new Uint8Array(), width: 800, height: 200 },
  };

  it("Logo links, Name und Kontaktdaten rechtsbündig, Linie, Titel darunter", () => {
    const [ops = []] = layoutReport({ ...input(1), letterhead }, measure);
    const logo = ops.find((o) => o.kind === "logo");
    expect(logo).toMatchObject({ x: MARGIN, width: 200, height: 50 });
    for (const line of [letterhead.name, ...letterhead.lines]) {
      const op = ops.find((o) => o.kind === "text" && o.text === line);
      if (op?.kind !== "text") throw new Error(line);
      expect(op.x + measure(op.text, op.size, false)).toBeCloseTo(PAGE[0] - MARGIN);
    }
    const rule = ops.find((o) => o.kind === "rule");
    const title = ops.find((o) => o.kind === "text" && o.text === "Bericht");
    if (rule?.kind !== "rule" || title?.kind !== "text" || logo?.kind !== "logo") throw new Error("fehlt");
    expect(rule.y).toBeLessThan(logo.y);
    expect(title.y).toBeLessThan(rule.y);
  });

  it("mehrseitig: Kopf nur auf Seite 1, keine Zeile geht verloren oder läuft in den Fuß", () => {
    const pages = layoutReport({ ...input(80), letterhead }, measure);
    expect(pages.length).toBeGreaterThan(2);
    expect(pages.flatMap(texts).filter((t) => t.startsWith("Person "))).toHaveLength(80);
    pages.forEach((ops, i) => {
      expect(ops.some((o) => o.kind === "logo")).toBe(i === 0);
      for (const o of ops) {
        if (o.kind === "text" && o.text.startsWith("Person ")) expect(o.y).toBeGreaterThan(MARGIN);
      }
    });
  });

  it("erzeugt ein gültiges PDF mit eingebettetem Logo", async () => {
    const data = await sharp({
      create: { width: 80, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } },
    })
      .png()
      .toBuffer();
    const font = (name: string) => readFileSync(join(srcDir, "../assets/fonts", name));
    const fonts = { regular: font("NotoSans-Regular.ttf"), bold: font("NotoSans-Bold.ttf") };
    const head = { ...letterhead, logo: { data, width: 80, height: 20 } };
    const pdf = await buildTableReport({ ...input(80), letterhead: head, fonts });
    const plain = await buildTableReport({ ...input(80), fonts });
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThan(2);
    expect(Buffer.from(pdf).includes("/Subtype /Image")).toBe(true);
    expect(Buffer.from(plain).includes("/Subtype /Image")).toBe(false);
  });
});

describe("PDF-Bericht: Text, Bilder, Zeilen zum Ausfüllen", () => {
  it("bricht an Wörtern um, teilt zu lange Wörter und verliert nichts", () => {
    // 10 Zeichen je Zeile (10 pt mal 0,5).
    expect(wrap("eins zwei drei", 10, 50, measure)).toEqual(["eins zwei", "drei"]);
    expect(wrap("a\n\nb", 10, 50, measure)).toEqual(["a", "", "b"]);
    const long = "x".repeat(23);
    const parts = wrap(long, 10, 50, measure);
    expect(parts.every((p) => p.length <= 10)).toBe(true);
    expect(parts.join("")).toBe(long);
  });

  it("langer Text vor und nach der Tabelle läuft auf weitere Seiten, nie in den Fuß", () => {
    const paragraph = Array.from({ length: 1500 }, (_, i) => `w${i}`).join(" ");
    const pages = layoutReport({ ...input(3), intro: [paragraph], outro: [paragraph] }, measure);
    expect(pages.length).toBeGreaterThan(2);
    const words = pages.flatMap(texts).flatMap((t) => t.split(" ").filter((w) => /^w\d+$/.test(w)));
    expect(words).toHaveLength(3000);
    for (const op of pages.flat()) {
      if (op.kind === "text" && /^w\d/.test(op.text)) expect(op.y).toBeGreaterThanOrEqual(MARGIN);
    }
    // Der Tabellenkopf steht genau vor den drei Zeilen, nicht auf reinen Textseiten.
    expect(pages.filter((ops) => texts(ops).includes("Status"))).toHaveLength(1);
  });

  it("Bild in einer Zelle: Seitenverhältnis bleibt, Zeile wird höher", () => {
    const image = { png: new Uint8Array(), width: 800, height: 300 };
    const rows = [
      ["Unterschrift", image],
      ["Danach", "Text"],
    ];
    const [ops = []] = layoutReport({ ...input(0), rows }, measure);
    const picture = ops.find((o) => o.kind === "image");
    const after = ops.find((o) => o.kind === "text" && o.text === "Danach");
    if (picture?.kind !== "image" || after?.kind !== "text") throw new Error("fehlt");
    expect(picture.width / picture.height).toBeCloseTo(800 / 300);
    expect(picture.height).toBeLessThanOrEqual(IMAGE_ROW_HEIGHT);
    expect(after.y + after.size).toBeLessThanOrEqual(picture.y);
  });

  it("Liste zum Ausfüllen: Linie unter jeder hohen Zeile, keine Streifen", () => {
    const [ops = []] = layoutReport({ ...input(4), rowHeight: 36, ruled: true }, measure);
    expect(ops.filter((o) => o.kind === "stripe")).toHaveLength(0);
    const lines = ops.filter((o) => o.kind === "rule").map((o) => o.y);
    expect(lines).toHaveLength(5);
    expect((lines[1] ?? 0) - (lines[2] ?? 0)).toBeCloseTo(36);
  });
});
