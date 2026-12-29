import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEV_DATA_ENCRYPTION_KEY, openPhoto } from "@malerhub/shared/photo-crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { localPhotoWriter } from "../scripts/demo-storage";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const license = "license-check/tenant/check/a.jpg";

describe("Demo-Fotos", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "mh-demo-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("verschlüsselt nur Führerscheinfotos", async () => {
    const write = localPhotoWriter({ STORAGE_LOCAL_DIR: dir });
    await write?.(license, jpeg);
    await write?.("reports/tenant/r.jpg", jpeg);
    const context = { dataEncryptionKey: DEV_DATA_ENCRYPTION_KEY, tenantId: "tenant", storageKey: license };
    expect([...openPhoto(await readFile(join(dir, license)), context)]).toEqual([...jpeg]);
    expect([...(await readFile(join(dir, "reports/tenant/r.jpg")))]).toEqual([...jpeg]);
  });

  it("schreibt auf einem Server ohne Schlüssel keine Führerscheinfotos", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const write = localPhotoWriter({
      STORAGE_LOCAL_DIR: join(dir, "server"),
      MALERHUB_ENVIRONMENT: "staging",
    });
    await write?.(license, jpeg);
    await expect(readFile(join(dir, "server", license))).rejects.toThrow();
    warn.mockRestore();
  });
});
