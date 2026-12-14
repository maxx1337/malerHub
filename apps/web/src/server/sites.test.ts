import { customers, sites } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listSites } from "./sites";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;

beforeAll(async () => {
  t = await createTestDatabase();
  // Eigene, übersichtliche Daten statt Seed.
  await t.owner.delete(sites);
  await t.owner.delete(customers);
  await t.owner.insert(customers).values([
    { tenantId: A, externalId: "K1", name: "Kunde Eins" },
    { tenantId: B, externalId: "K1", name: "Fremder Kunde" },
  ]);
  await t.owner.insert(sites).values([
    {
      tenantId: A,
      externalId: "S9",
      number: "9",
      name: "Treppenhaus",
      city: "Musterstadt",
      customerExternalId: "K1",
    },
    { tenantId: A, externalId: "S10", number: "10", name: "Fassade 100%", city: "Beispielhausen" },
    { tenantId: A, externalId: "S8", number: "8", name: "Alt", city: "Musterstadt", active: false },
    { tenantId: B, externalId: "S1", number: "1", name: "Treppenhaus B", customerExternalId: "K1" },
  ]);
});
afterAll(async () => {
  await t?.close();
});

describe("Baustellen-Liste", () => {
  it("Büro: aktive Baustellen, neueste Nummer zuerst, mit Kunde des eigenen Betriebs", async () => {
    const list = await listSites(t.app, seedContext("aOffice"));
    expect(list.map((s) => [s.number, s.customerName])).toEqual([
      ["10", null],
      ["9", "Kunde Eins"],
    ]);
  });

  it("Büro: auf Wunsch auch inaktive, aktive zuerst", async () => {
    const list = await listSites(t.app, seedContext("aOffice"), { includeInactive: true });
    expect(list.map((s) => s.number)).toEqual(["10", "9", "8"]);
  });

  it("Baustelle: nur aktive, nie Kundennamen – auch wenn inaktive verlangt werden", async () => {
    const list = await listSites(t.app, seedContext("aWorker1"), { includeInactive: true });
    expect(list.map((s) => [s.number, s.customerName])).toEqual([
      ["10", null],
      ["9", null],
    ]);
  });

  it("Suche über Nummer, Bezeichnung und Ort; % ist ein normales Zeichen", async () => {
    const ctx = seedContext("aOffice");
    expect((await listSites(t.app, ctx, { query: "treppen" })).map((s) => s.number)).toEqual(["9"]);
    expect((await listSites(t.app, ctx, { query: "beispiel" })).map((s) => s.number)).toEqual(["10"]);
    expect((await listSites(t.app, ctx, { query: "100%" })).map((s) => s.number)).toEqual(["10"]);
    expect(await listSites(t.app, ctx, { query: "%" })).toHaveLength(1);
  });
});
