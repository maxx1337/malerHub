import { hashImportKey, IMPORT_KEY_RE } from "@malerhub/shared/import-key";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDevImportKey, createImportKey, DEV_SYNC_KEY_NAME, revokeImportKeys } from "../src/import-keys";
import { importApiKeys } from "../src/schema";
import { createTestDatabase, SEED, type TestDatabase } from "../src/testing";

let t: TestDatabase;
const A = SEED.tenants.a.id;

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => t?.close());

const validKeys = (name: string) =>
  t.owner
    .select({ id: importApiKeys.id })
    .from(importApiKeys)
    .where(and(eq(importApiKeys.tenantId, A), eq(importApiKeys.name, name), isNull(importApiKeys.revokedAt)));

describe("Import-Schlüssel (Betreiber-Werkzeuge)", () => {
  it("Dev-Schlüssel: gültig für die Import-API, ein neuer widerruft den alten", async () => {
    const first = await createDevImportKey(t.owner, SEED.tenants.a.slug);
    expect(first).toMatch(IMPORT_KEY_RE);
    expect(await t.import.isValidKey(hashImportKey(first))).toBe(true);

    const second = await createDevImportKey(t.owner, SEED.tenants.a.slug);
    expect(second).not.toBe(first);
    expect(await t.import.isValidKey(hashImportKey(first))).toBe(false);
    expect(await t.import.isValidKey(hashImportKey(second))).toBe(true);
    expect(await validKeys(DEV_SYNC_KEY_NAME)).toHaveLength(1);
  });

  it("Dev-Schlüssel lässt andere Schlüssel des Betriebs stehen", async () => {
    const office = await createImportKey(t.owner, A, "Büro-Server");
    await createDevImportKey(t.owner, SEED.tenants.a.slug);
    expect(await t.import.isValidKey(hashImportKey(office))).toBe(true);
  });

  it("widerruft per Präfix", async () => {
    const key = await createImportKey(t.owner, A, "Alt");
    const [row] = await t.owner
      .select({ prefix: importApiKeys.keyPrefix })
      .from(importApiKeys)
      .where(eq(importApiKeys.keyHash, hashImportKey(key)));
    expect(await revokeImportKeys(t.owner, A, { keyPrefix: row?.prefix ?? "" })).toBe(1);
    expect(await t.import.isValidKey(hashImportKey(key))).toBe(false);
  });

  it("unbekannter Betrieb: Fehler", async () => {
    await expect(createDevImportKey(t.owner, "gibt-es-nicht")).rejects.toThrow(/nicht gefunden/);
  });
});
