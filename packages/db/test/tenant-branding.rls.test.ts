import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tenantBranding } from "../src/schema";
import {
  createTestDatabase,
  expectDbError,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "../src/testing";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;

function save(key: SeedUserKey, displayName: string) {
  const ctx = seedContext(key);
  return t.app.withTenant(ctx, (tx) =>
    tx
      .insert(tenantBranding)
      .values({ tenantId: ctx.tenantId, displayName })
      .onConflictDoUpdate({ target: tenantBranding.tenantId, set: { displayName, updatedAt: sql`now()` } }),
  );
}

const visible = (key: SeedUserKey) =>
  t.app.withTenant(seedContext(key), (tx) =>
    tx.select({ tenantId: tenantBranding.tenantId, name: tenantBranding.displayName }).from(tenantBranding),
  );

beforeAll(async () => {
  t = await createTestDatabase();
  await save("aAdmin", "Betrieb A");
  await save("bAdmin", "Betrieb B");
});
afterAll(async () => {
  await t?.close();
});

describe("tenant_branding", () => {
  it("alle im Betrieb lesen nur den eigenen Betrieb", async () => {
    expect(await visible("aWorker1")).toEqual([{ tenantId: A, name: "Betrieb A" }]);
    expect(await visible("bWorker1")).toEqual([{ tenantId: B, name: "Betrieb B" }]);
  });

  it("nur Admin ändert, und nur im eigenen Betrieb", async () => {
    for (const key of ["aOffice", "aWorker1"] as const) {
      const rows = await t.app.withTenant(seedContext(key), (tx) =>
        tx
          .update(tenantBranding)
          .set({ displayName: "Fremd" })
          .returning({ tenantId: tenantBranding.tenantId }),
      );
      expect(rows).toEqual([]);
      await expectDbError(save(key, "Fremd"), /row-level security/);
    }
    const foreign = await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx
        .update(tenantBranding)
        .set({ displayName: "Fremd" })
        .where(eq(tenantBranding.tenantId, B))
        .returning({ tenantId: tenantBranding.tenantId }),
    );
    expect(foreign).toEqual([]);
    expect(await visible("bAdmin")).toEqual([{ tenantId: B, name: "Betrieb B" }]);
  });

  it("Akzentfarbe: nur Hex-Werte, nur Admin", async () => {
    const paint = (key: SeedUserKey, accentColor: string | null) =>
      t.app.withTenant(seedContext(key), (tx) =>
        tx.update(tenantBranding).set({ accentColor }).returning({ color: tenantBranding.accentColor }),
      );
    expect(await paint("aAdmin", "#0033cc")).toEqual([{ color: "#0033cc" }]);
    for (const key of ["aOffice", "aManagement", "aWorker1"] as const) {
      expect(await paint(key, "#ff0000")).toEqual([]);
    }
    for (const bad of ["red", "#FFF", "#0033cc;}"]) {
      await expectDbError(paint("aAdmin", bad), /tenant_branding_accent_ck/);
    }
    const [other] = await t.app.withTenant(seedContext("bAdmin"), (tx) =>
      tx.select({ color: tenantBranding.accentColor }).from(tenantBranding),
    );
    expect(other?.color).toBeNull();
  });

  it("löschen darf die App nicht", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.delete(tenantBranding)),
      /permission denied/,
    );
  });
});
