import { randomBytes, randomUUID } from "node:crypto";
import { strFromU8, strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "@/server/storage/types";
import { PACKAGE_PART_BYTES } from "./domain";
import {
  createPackageReader,
  deletePackageFiles,
  packageAccess,
  packagePrefix,
  readPackageAccess,
  readRange,
  storePart,
  unpack,
} from "./packages";
import {
  extract,
  filenameDecoder,
  injectBridge,
  inspectPackage,
  normalizePath,
  PACKAGE_LIMITS,
  packageCsp,
  parseManifest,
} from "./scorm";
import { TEST_MANIFEST, testPackage } from "./test-package";

describe("Paket prüfen", () => {
  it("Titel, Startdatei und erlaubte Dateien", () => {
    const found = inspectPackage(testPackage({ "schema.xsd": "x", "setup.exe": "x" }));
    expect(found).toMatchObject({ title: "Leitern & Tritte", launch: "start.html" });
    expect(found.entries.map((e) => e.path).sort()).toEqual(["imsmanifest.xml", "kurs.js", "start.html"]);
  });

  it("alles in einem Ordner gepackt geht auch, Parameter der Startdatei bleiben", () => {
    const zip = testPackage({ "imsmanifest.xml": TEST_MANIFEST("start.html?lms=1") }, "Kurs/");
    const found = inspectPackage(zip);
    expect(found.launch).toBe("start.html?lms=1");
    expect(found.entries.map((e) => e.path)).toContain("kurs.js");
  });

  it.each([
    ["kein Zip", strToU8("hallo"), "keine gültige Zip-Datei"],
    ["Pfad aus dem Paket hinaus", testPackage({ "../boese.js": "x" }), "ungültige Dateinamen"],
    ["Startdatei fehlt", testPackage({ "imsmanifest.xml": TEST_MANIFEST("weg.html") }), "Startdatei"],
    [
      "Startdatei im Internet",
      testPackage({ "imsmanifest.xml": TEST_MANIFEST("https://example.test/a.html") }),
      "Startdatei",
    ],
    [
      "SCORM 2004",
      testPackage({ "imsmanifest.xml": TEST_MANIFEST("start.html", "2004 3rd Edition") }),
      "SCORM 2004",
    ],
  ])("lehnt ab: %s", (_name, zip, message) => {
    expect(() => inspectPackage(zip)).toThrow(message);
  });

  it("lehnt mehrere Lernmodule und fehlendes Manifest ab", () => {
    const two = TEST_MANIFEST().replace("</organization>", '<item identifierref="r2"/></organization>');
    expect(() =>
      parseManifest(two.replace("</resources>", '<resource identifier="r2" href="b.html"/></resources>')),
    ).toThrow("mehrere Lernmodule");
    const files = inspectPackage(testPackage()).entries;
    expect(files.length).toBe(3);
    expect(() => inspectPackage(testPackage({}, "a/b/").slice(0, 40))).toThrow("keine gültige Zip-Datei");
  });

  it("unkomprimierte Datei mit falscher Größe und mehrfach genutzte Daten werden abgelehnt", () => {
    const zip = zipSync(
      { "imsmanifest.xml": strToU8(TEST_MANIFEST()), "a.txt": new Uint8Array(50_000) },
      { level: 0 },
    );
    const raw = Buffer.from(zip);
    const entry = raw.lastIndexOf(Buffer.from("a.txt")) - 46;
    raw.writeUInt32LE(1, entry + 24);
    expect(() => inspectPackage(new Uint8Array(raw))).toThrow("beschädigt");
    // Beide Einträge zeigen auf dieselben Daten: zusammen mehr als die ganze Datei.
    const overlap = Buffer.from(zip);
    const first = overlap.lastIndexOf(Buffer.from("imsmanifest.xml")) - 46;
    overlap.writeUInt32LE(50_000, first + 20);
    overlap.writeUInt32LE(50_000, first + 24);
    expect(() => inspectPackage(new Uint8Array(overlap))).toThrow("beschädigt");
  });

  it("Umlaute in Dateinamen: DOS-Kodierung, UTF-8 und zerlegte Zeichen", () => {
    expect(filenameDecoder(Uint8Array.from([0x9a, 0x62, 0x75, 0x6e, 0x67, 0xe1]))).toBe("Übungß");
    expect(filenameDecoder(strToU8("Übung"))).toBe("Übung");
    expect(normalizePath("U\u0308bung.png")).toBe("\u00dcbung.png");
  });

  it("falsche Größenangabe im Zip füllt den Speicher nicht", () => {
    const zip = testPackage({ "gross.txt": "a".repeat(200_000) });
    // Angabe „unkomprimierte Größe“ im Verzeichnis auf 10 Byte setzen.
    const name = Buffer.from("gross.txt");
    const raw = Buffer.from(zip);
    raw.writeUInt32LE(10, raw.lastIndexOf(name) - 46 + 24);
    let size = 0;
    try {
      size = extract(new Uint8Array(raw), [{ name: "gross.txt" }])[0]?.data.length ?? 0;
    } catch {
      // Abbruch ist auch in Ordnung.
    }
    expect(size).toBeLessThanOrEqual(10);
  });

  it("Pfade", () => {
    expect(normalizePath("a\\b/./c.js")).toBe("a/b/c.js");
    expect(normalizePath("a/../b.js")).toBe("b.js");
    expect(normalizePath("../b.js")).toBeNull();
    expect(PACKAGE_LIMITS.files).toBeGreaterThan(400);
  });
});

describe("Schnittstelle und Abschottung", () => {
  it("setzt die Schnittstelle vor alle Skripte, andere Bytes bleiben gleich", () => {
    const html = Uint8Array.from([...strToU8("<html><head><script src=a.js></script>"), 0xfc, 0xe4]);
    const out = Buffer.from(injectBridge(html)).toString("latin1");
    expect(out.indexOf("window.API=API")).toBeLessThan(out.indexOf("src=a.js"));
    expect(out.endsWith("\u00fc\u00e4")).toBe(true);
  });

  /** Führt die Schnittstelle in einem nachgebauten Fenster aus. */
  function runBridge() {
    const sent: { status: string }[] = [];
    const listeners: ((e: { source: unknown; data: unknown }) => void)[] = [];
    const host = { postMessage: (m: { status: string }) => sent.push(m) };
    const win: Record<string, unknown> = {
      parent: host,
      name: "",
      addEventListener: (_: string, fn: (typeof listeners)[number]) => listeners.push(fn),
      localStorage: {},
      sessionStorage: {},
    };
    const html = Buffer.from(injectBridge(strToU8("<head>"))).toString("latin1");
    const code = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
    new Function("window", code)(win);
    return { sent, listeners, api: win.API as Record<string, (...a: string[]) => string> };
  }
  const last = (sent: { status: string }[]) => sent.at(-1)?.status;

  it("Paket ohne eigenen Lernstand gilt am Ende als abgeschlossen, eines mit Lernstand nicht", () => {
    const silent = runBridge();
    silent.api.LMSFinish?.("");
    expect(last(silent.sent)).toBe("completed");
    const failed = runBridge();
    failed.api.LMSSetValue?.("cmi.core.lesson_status", "failed");
    failed.api.LMSFinish?.("");
    expect(last(failed.sent)).toBe("failed");
  });

  it("Meldungen aus einem inneren Rahmen werden weitergereicht, andere nicht", () => {
    const { sent, listeners } = runBridge();
    listeners[0]?.({ source: {}, data: { type: "malerhub-scorm", status: "passed" } });
    listeners[0]?.({ source: {}, data: { type: "anderes", status: "passed" } });
    expect(sent.map((m) => m.status)).toEqual(["passed"]);
  });

  it("CSP: leerer Ursprung, nur das eigene Paket, kein Internet", () => {
    const csp = packageCsp("https://app.example.test", "/lernpaket/x");
    expect(csp).toContain("sandbox allow-scripts;");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("default-src https://app.example.test/lernpaket/x/ ");
    expect(csp).not.toContain("*");
  });
});

describe("Dateien", () => {
  const tenantId = randomUUID();
  const packageId = randomUUID();
  const prefix = packagePrefix(tenantId, packageId);

  it("setzt Teile zusammen, liefert nur Dateien der Liste und räumt alles weg", async () => {
    const storage = createMemoryStorage();
    // Zufall lässt sich nicht verkleinern: ergibt sicher zwei Teile.
    const zip = testPackage({ "gross.txt": randomBytes(4_500_000).toString("base64") });
    expect(zip.length).toBeGreaterThan(PACKAGE_PART_BYTES);
    await storePart(storage, prefix, 0, zip.slice(0, PACKAGE_PART_BYTES));
    await expect(unpack(storage, prefix, zip.length)).rejects.toThrow("unvollständig");
    await storePart(storage, prefix, 1, zip.slice(PACKAGE_PART_BYTES));
    expect(await unpack(storage, prefix, zip.length)).toEqual({
      title: "Leitern & Tritte",
      launch: "start.html",
      fileCount: 4,
    });
    expect([...storage.files.keys()].some((k) => k.includes("part-"))).toBe(false);

    const read = createPackageReader(storage);
    expect(strFromU8((await read(prefix, "start.html")) ?? new Uint8Array())).toContain("Leitern sicher");
    expect(await read(prefix, "files.json")).toBeNull();
    expect(await read(prefix, "../x")).toBeNull();

    expect(await deletePackageFiles(storage, prefix)).toBe(5);
    expect(storage.files.size).toBe(0);
  });

  it("Schlüssel im Pfad: gilt für ein Paket und läuft ab, Änderungen fallen auf", () => {
    const key = randomBytes(32);
    const now = Date.parse("2026-12-24T10:00:00Z");
    const access = packageAccess(key, tenantId, packageId, now);
    expect(readPackageAccess(key, access, now)).toBe(prefix);
    expect(readPackageAccess(key, access, now + 2 * 3600_000 - 1)).toBe(prefix);
    expect(readPackageAccess(key, access, now + 4 * 3600_000)).toBeNull();
    expect(readPackageAccess(key, access.replace(packageId, randomUUID()), now)).toBeNull();
    expect(readPackageAccess(randomBytes(32), access, now)).toBeNull();
    expect(readPackageAccess(key, "x", now)).toBeNull();
  });

  it("Teilbereiche für Videos", () => {
    expect(readRange(null, 100)).toBeNull();
    expect(readRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(readRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(readRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(readRange("bytes=100-", 100)).toBe("invalid");
  });
});
