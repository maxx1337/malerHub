import { randomBytes, randomUUID } from "node:crypto";
import { strFromU8, strToU8 } from "fflate";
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
