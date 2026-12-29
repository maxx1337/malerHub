import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEV_DATA_ENCRYPTION_KEY } from "@malerhub/shared/photo-crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLocalStorage } from "@/server/storage/local";
import { licensePhotoStore } from "./photo-store";

const tenantId = "11111111-1111-4111-8111-111111111111";
const key = `license-check/${tenantId}/check/a.jpg`;
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe("Führerscheinfotos auf der Platte", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "mh-fotos-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("liegt nicht als JPEG auf der Platte, der Abruf liefert das Original", async () => {
    const photos = licensePhotoStore(createLocalStorage(dir), DEV_DATA_ENCRYPTION_KEY);
    await photos?.put(tenantId, key, jpeg);
    const onDisk = await readFile(join(dir, key));
    expect(onDisk.includes(Buffer.from(jpeg))).toBe(false);
    expect([...((await photos?.get(tenantId, key)) ?? [])]).toEqual([...jpeg]);
  });

  it("liefert mit falschem Schlüssel oder fremdem Betrieb nichts, ohne Pfad im Log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const storage = createLocalStorage(dir);
    await licensePhotoStore(storage, DEV_DATA_ENCRYPTION_KEY)?.put(tenantId, key, jpeg);
    const other = Buffer.alloc(32, 7).toString("base64");
    expect(await licensePhotoStore(storage, other)?.get(tenantId, key)).toBeNull();
    expect(await licensePhotoStore(storage, DEV_DATA_ENCRYPTION_KEY)?.get("anderer", key)).toBeNull();
    expect(log.mock.calls.flat().join(" ")).not.toContain(tenantId);
    log.mockRestore();
  });

  it("speichert ohne Schlüssel nicht", () => {
    expect(licensePhotoStore(createLocalStorage(dir), undefined)).toBeNull();
  });
});
