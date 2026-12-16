import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createLocalStorage } from "./local";
import { createS3Storage, parseListResponse } from "./s3";
import { deriveUrlKey, signPath, verifySignedPath } from "./signed-url";
import { assertValidKey, createMemoryStorage } from "./types";

const dirs: string[] = [];
afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

describe("Speicherschlüssel", () => {
  it("lehnt Pfad-Tricks ab", () => {
    expect(() => assertValidKey("license-check/a/b.jpg")).not.toThrow();
    for (const bad of ["../x", "/etc/passwd", "a/../../x", "license-check/./x", "license-check", "a//b"]) {
      expect(() => assertValidKey(bad), bad).toThrow();
    }
  });
});

describe("lokaler Speicher", () => {
  async function newStorage() {
    const dir = await mkdtemp(join(tmpdir(), "malerhub-storage-"));
    dirs.push(dir);
    return { dir, storage: createLocalStorage(dir) };
  }

  it("speichert, listet und löscht Dateien", async () => {
    const { storage } = await newStorage();
    const key = "license-check/t1/c1/foto.jpg";
    await storage.put(key, new Uint8Array([1, 2, 3]), "image/jpeg");
    expect(Array.from((await storage.get(key)) ?? [])).toEqual([1, 2, 3]);
    expect((await storage.list("license-check/t1/")).map((o) => o.key)).toEqual([key]);
    expect(await storage.list("license-check/t2/")).toEqual([]);
    await storage.delete(key);
    await storage.delete(key); // schon weg: kein Fehler
    expect(await storage.get(key)).toBeNull();
  });

  // Windows kennt keine Unix-Dateirechte (Node meldet dort immer 666). Geprüft wird unter Linux (CI, Produktion).
  it.skipIf(process.platform === "win32")("legt Dateien nur für den Besitzer lesbar an (0600)", async () => {
    const { dir, storage } = await newStorage();
    const key = "license-check/t1/c1/foto.jpg";
    await storage.put(key, new Uint8Array([1, 2, 3]), "image/jpeg");
    expect(((await stat(join(dir, key))).mode & 0o777).toString(8)).toBe("600");
  });
});

describe("S3-Speicher", () => {
  it("signiert Anfragen (SigV4) und nutzt den Pfad-Stil", async () => {
    const calls: Request[] = [];
    const storage = createS3Storage(
      {
        endpoint: "https://s3.example.test",
        region: "eu-central",
        bucket: "fotos",
        accessKeyId: "AKIDTEST",
        secretAccessKey: "geheim",
      },
      async (input) => {
        const req = input as Request;
        calls.push(req);
        return new Response(req.method === "GET" ? "nicht da" : null, {
          status: req.method === "GET" ? 404 : 200,
        });
      },
    );
    await storage.put("license-check/t/c/f.jpg", new Uint8Array([1]), "image/jpeg");
    expect(await storage.get("license-check/t/c/f.jpg")).toBeNull();
    await storage.delete("license-check/t/c/f.jpg");
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "PUT https://s3.example.test/fotos/license-check/t/c/f.jpg",
      "GET https://s3.example.test/fotos/license-check/t/c/f.jpg",
      "DELETE https://s3.example.test/fotos/license-check/t/c/f.jpg",
    ]);
    expect(calls[0]?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDTEST\//);
  });

  it("liest ListObjectsV2 inkl. Fortsetzung", () => {
    const parsed = parseListResponse(
      `<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>a/b&amp;c.jpg</Key><LastModified>2026-01-02T03:04:05.000Z</LastModified></Contents><NextContinuationToken>abc</NextContinuationToken></ListBucketResult>`,
    );
    expect(parsed.objects).toEqual([
      { key: "a/b&c.jpg", lastModified: new Date("2026-01-02T03:04:05.000Z") },
    ]);
    expect(parsed.nextToken).toBe("abc");
  });
});

describe("signierte URLs", () => {
  const key = deriveUrlKey("test-secret-mindestens-32-zeichen-lang!!");
  it("gelten nur für den Pfad und bis zum Ablauf", () => {
    const now = Date.UTC(2026, 0, 1);
    const signed = signPath(key, "/api/fuehrerschein/fotos/abc", now, 120);
    const params = new URL(signed, "http://x").searchParams;
    expect(verifySignedPath(key, "/api/fuehrerschein/fotos/abc", params, now + 60_000)).toBe(true);
    expect(verifySignedPath(key, "/api/fuehrerschein/fotos/abc", params, now + 121_000)).toBe(false);
    expect(verifySignedPath(key, "/api/fuehrerschein/fotos/xyz", params, now)).toBe(false);
    const other = deriveUrlKey("anderes-secret-mindestens-32-zeichen!!!");
    expect(verifySignedPath(other, "/api/fuehrerschein/fotos/abc", params, now)).toBe(false);
  });
});

describe("Speicher im Arbeitsspeicher", () => {
  it("verhält sich wie die anderen", async () => {
    const storage = createMemoryStorage();
    await storage.put("x/y.jpg", new Uint8Array([9]), "image/jpeg");
    expect((await storage.list("x/")).length).toBe(1);
    await storage.delete("x/y.jpg");
    expect(storage.files.size).toBe(0);
  });
});
