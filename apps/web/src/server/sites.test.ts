import { auditLog, customers, sites } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getSite, listSites } from "./sites";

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
      street: "Musterweg 12",
      postalCode: "12345",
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

  it("Büro: Sortierung nach Spalte und Richtung, Aktive bleiben oben", async () => {
    const ctx = seedContext("aOffice");
    const numbers = async (opts: Parameters<typeof listSites>[2]) =>
      (await listSites(t.app, ctx, { includeInactive: true, ...opts })).map((s) => s.number);
    expect(await numbers({ sort: "number", descending: false })).toEqual(["9", "10", "8"]);
    expect(await numbers({ sort: "name" })).toEqual(["10", "9", "8"]);
    expect(await numbers({ sort: "name", descending: true })).toEqual(["9", "10", "8"]);
    expect(await numbers({ sort: "city" })).toEqual(["10", "9", "8"]);
    // Ohne Wert (hier: kein Startdatum) bleibt am Ende, auch absteigend.
    expect(await numbers({ sort: "period", descending: true })).toEqual(["10", "9", "8"]);
  });

  it("Büro: nach Kunde (ohne Kunde am Ende) und nach Status (absteigend: Abgeschlossene zuerst)", async () => {
    const ctx = seedContext("aOffice");
    const numbers = async (opts: Parameters<typeof listSites>[2]) =>
      (await listSites(t.app, ctx, { includeInactive: true, ...opts })).map((s) => s.number);
    expect(await numbers({ sort: "customer" })).toEqual(["9", "10", "8"]);
    expect(await numbers({ sort: "status" })).toEqual(["10", "9", "8"]);
    expect(await numbers({ sort: "status", descending: true })).toEqual(["8", "10", "9"]);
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

  it("Baustelle: ohne Straße und PLZ, Straße ist auch kein Suchfeld", async () => {
    const ctx = seedContext("aWorker1");
    const [site] = await listSites(t.app, ctx, { query: "treppen" });
    expect(site).toMatchObject({ street: null, postalCode: null, city: "Musterstadt" });
    expect(await listSites(t.app, ctx, { query: "musterweg" })).toEqual([]);
    const office = await listSites(t.app, seedContext("aOffice"), { query: "musterweg" });
    expect(office.map((s) => [s.street, s.postalCode])).toEqual([["Musterweg 12", "12345"]]);
  });

  it("Ansehen von Kundennamen wird protokolliert (nur Anzahl), ohne Kundennamen nicht", async () => {
    const viewsOf = (key: "aOffice" | "aWorker1") =>
      t.owner
        .select({ details: auditLog.details })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.actorUserId, SEED.users[key].id),
            eq(auditLog.action, "view"),
            eq(auditLog.entityType, "customer"),
          ),
        );
    await t.owner.delete(auditLog).where(eq(auditLog.entityType, "customer"));
    await listSites(t.app, seedContext("aOffice"));
    await listSites(t.app, seedContext("aOffice"), { query: "fassade" });
    await listSites(t.app, seedContext("aWorker1"));
    expect(await viewsOf("aOffice")).toEqual([{ details: { count: 1 } }]);
    expect(await viewsOf("aWorker1")).toEqual([]);
  });
});

describe("Baustellen-Detail", () => {
  const idOf = async (externalId: string, tenantId = A) => {
    const [row] = await t.owner
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.tenantId, tenantId), eq(sites.externalId, externalId)));
    if (!row) throw new Error("Baustelle fehlt");
    return row.id;
  };

  it("Büro sieht Adresse und Kunde (protokolliert), Baustelle ohne Straße und Kunde", async () => {
    const id = await idOf("S9");
    const office = await getSite(t.app, seedContext("aOffice"), id);
    expect(office).toMatchObject({
      street: "Musterweg 12",
      customerName: "Kunde Eins",
      addressHidden: false,
    });
    const worker = await getSite(t.app, seedContext("aWorker1"), id);
    expect(worker).toMatchObject({ street: null, postalCode: null, customerName: null, addressHidden: true });
    const views = await t.owner
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "customer"), eq(auditLog.action, "view")));
    expect(views.length).toBeGreaterThan(0);
  });

  it("inaktive Baustelle für die Baustelle und fremde Mandanten: nicht gefunden", async () => {
    expect(await getSite(t.app, seedContext("aWorker1"), await idOf("S8"))).toBeNull();
    expect(await getSite(t.app, seedContext("aOffice"), await idOf("S8"))).not.toBeNull();
    expect(await getSite(t.app, seedContext("aOffice"), await idOf("S1", B))).toBeNull();
    expect(await getSite(t.app, seedContext("aOffice"), "kein-uuid")).toBeNull();
  });
});
