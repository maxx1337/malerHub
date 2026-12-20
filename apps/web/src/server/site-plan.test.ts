import { ForbiddenError } from "@malerhub/auth";
import {
  auditLog,
  employeeLinks,
  siteAssignments,
  siteContacts,
  siteItems,
  siteMaterials,
  sites,
} from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  myAssignments,
  siteAssignmentFor,
  siteContactsFor,
  siteItemsFor,
  siteMaterialsFor,
} from "./site-plan";
import { getSite, listSites } from "./sites";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;

/** Heutiger Kalendertag in deutscher Zeit plus n Tage. */
const day = (offset: number) => {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
};
const ctx = (key: SeedUserKey) => seedContext(key);

const ids = new Map<string, string>();
const idOf = (externalId: string) => {
  const id = ids.get(externalId);
  if (!id) throw new Error(`Baustelle ${externalId} fehlt`);
  return id;
};

beforeAll(async () => {
  t = await createTestDatabase();
  await t.owner.delete(sites);
  const site = (externalId: string, over: Record<string, unknown> = {}) => ({
    tenantId: A,
    externalId,
    number: externalId.replace("S", ""),
    name: `Baustelle ${externalId}`,
    street: `Weg ${externalId}`,
    postalCode: "12345",
    city: "Musterstadt",
    ...over,
  });
  const inserted = await t.owner
    .insert(sites)
    .values([
      site("S1"), // heute eingeplant (Willi)
      site("S2"), // in 7 Tagen (Willi): noch im Fenster
      site("S3"), // in 8 Tagen (Willi): noch nicht
      site("S4"), // nur gestern (Willi): vorbei
      site("S5"), // niemand eingeplant
      site("S6", { street: null, postalCode: null }), // eingeplant, aber ohne Adresse
      { ...site("SB"), tenantId: B },
    ])
    .returning({ id: sites.id, externalId: sites.externalId });
  for (const s of inserted) ids.set(s.externalId, s.id);
  await t.owner.insert(employeeLinks).values([
    { tenantId: A, userId: SEED.users.aWorker1.id, employeeExternalId: "M1" },
    { tenantId: A, userId: SEED.users.aWorker2.id, employeeExternalId: "M2" },
    { tenantId: A, userId: SEED.users.aOffice.id, employeeExternalId: "M3" },
  ]);
  const a = (e: string, siteId: string, emp: string, from: number, to = from) => ({
    tenantId: A,
    externalId: e,
    siteExternalId: siteId,
    employeeExternalId: emp,
    startDate: day(from),
    endDate: day(to),
  });
  await t.owner.insert(siteAssignments).values([
    a("E1", "S1", "M1", 0),
    a("E2", "S2", "M1", 7),
    a("E3", "S3", "M1", 8),
    a("E4", "S4", "M1", -1),
    a("E5", "S6", "M1", 1, 3),
    a("E6", "S1", "M2", 2), // Wanda auch auf S1
    a("E7", "S5", "M3", 0), // Büro-Person
  ]);
  await t.owner.insert(siteContacts).values([
    { tenantId: A, externalId: "S1:1", siteExternalId: "S1", name: "Pat Beispiel", phone: "01234 567890" },
    { tenantId: A, externalId: "S3:1", siteExternalId: "S3", name: "Alex Probe", phone: null },
  ]);
  await t.owner.insert(siteItems).values([
    {
      tenantId: A,
      externalId: "L2",
      siteExternalId: "S1",
      position: "01.2",
      title: "Vorbereitung",
      shortText: "Grundieren",
      quantity: "10.250",
      unit: "m²",
      sortOrder: 1,
    },
    {
      tenantId: A,
      externalId: "L1",
      siteExternalId: "S1",
      position: "01.1",
      title: "Vorbereitung",
      shortText: "Abdecken",
      quantity: null,
      unit: null,
      sortOrder: 0,
    },
  ]);
  await t.owner.insert(siteMaterials).values([
    {
      tenantId: A,
      externalId: "S1:T1:",
      siteExternalId: "S1",
      name: "Zeta Farbe",
      quantity: "2.000",
      unit: "Eimer",
    },
    {
      tenantId: A,
      externalId: "S1:A1:",
      siteExternalId: "S1",
      materialExternalId: "A1",
      name: "Alpha Grund",
      quantity: null,
      unit: null,
    },
  ]);
});
afterAll(async () => {
  await t?.close();
});

describe("myAssignments", () => {
  it("liefert die eigene Einteilung im Zeitraum, Adresse nur im Fenster heute bis +7 Tage", async () => {
    const { linked, assignments } = await myAssignments(t.app, ctx("aWorker1"), {
      from: day(-1),
      to: day(10),
    });
    expect(linked).toBe(true);
    expect(assignments.map((a) => [a.siteNumber, a.startDate, a.address?.street ?? null])).toEqual([
      ["4", day(-1), null],
      ["1", day(0), "Weg S1"],
      ["6", day(1), null],
      ["2", day(7), "Weg S2"],
      ["3", day(8), null],
    ]);
    expect(assignments.find((a) => a.siteNumber === "3")?.address).toBeNull();
    // Ohne Straße, aber im Fenster: Adressblock ohne Straße.
    expect(assignments.find((a) => a.siteNumber === "6")?.address).toEqual({
      street: null,
      postalCode: null,
      city: "Musterstadt",
    });
  });

  it("schneidet auf den Zeitraum zu und zeigt nie fremde Einteilung", async () => {
    const wanda = await myAssignments(t.app, ctx("aWorker2"), { from: day(0), to: day(30) });
    expect(wanda.assignments.map((a) => a.siteNumber)).toEqual(["1"]);
    const empty = await myAssignments(t.app, ctx("aWorker1"), { from: day(20), to: day(30) });
    expect(empty).toEqual({ linked: true, assignments: [] });
  });

  it("ohne Zuordnung zu einem Mitarbeiter: linked = false, keine Einträge", async () => {
    const result = await myAssignments(t.app, ctx("aManagement"), { from: day(-30), to: day(30) });
    expect(result).toEqual({ linked: false, assignments: [] });
  });

  it("auch das Büro sieht nur die eigene Einteilung", async () => {
    const result = await myAssignments(t.app, ctx("aOffice"), { from: day(-1), to: day(10) });
    expect(result.assignments.map((a) => a.siteNumber)).toEqual(["5"]);
  });
});

describe("siteAssignmentFor", () => {
  it("eingeplant heute bis +7 Tage: Einteilung, sonst null", async () => {
    const w = ctx("aWorker1");
    expect(await siteAssignmentFor(t.app, w, idOf("S1"))).toEqual({ startDate: day(0), endDate: day(0) });
    expect(await siteAssignmentFor(t.app, w, idOf("S2"))).toEqual({ startDate: day(7), endDate: day(7) });
    expect(await siteAssignmentFor(t.app, w, idOf("S3"))).toBeNull();
    expect(await siteAssignmentFor(t.app, w, idOf("S4"))).toBeNull();
    expect(await siteAssignmentFor(t.app, w, idOf("S5"))).toBeNull();
    expect(await siteAssignmentFor(t.app, w, "kein-uuid")).toBeNull();
    expect(await siteAssignmentFor(t.app, ctx("aManagement"), idOf("S1"))).toBeNull();
  });
});

describe("Adresse für eingeplante Baustellen (sites)", () => {
  it("Baustelle sieht Straße und PLZ nur bei eigener Einteilung im Fenster", async () => {
    const w = ctx("aWorker1");
    const detail = async (externalId: string) => getSite(t.app, w, idOf(externalId));
    expect(await detail("S1")).toMatchObject({ street: "Weg S1", postalCode: "12345", addressHidden: false });
    expect(await detail("S2")).toMatchObject({ street: "Weg S2", addressHidden: false });
    for (const externalId of ["S3", "S4", "S5"]) {
      expect(await detail(externalId)).toMatchObject({
        street: null,
        postalCode: null,
        city: "Musterstadt",
        addressHidden: true,
      });
    }
    // Eingeplant, aber ohne Adresse im Projekt: nicht „verborgen“, es fehlt nur.
    expect(await detail("S6")).toMatchObject({ street: null, addressHidden: false });
  });

  it("Liste: gleiche Regel, und die Straße bleibt für Mitarbeitende kein Suchfeld", async () => {
    const list = await listSites(t.app, ctx("aWorker1"));
    expect(list.map((s) => [s.number, s.street])).toEqual([
      ["6", null],
      ["5", null],
      ["4", null],
      ["3", null],
      ["2", "Weg S2"],
      ["1", "Weg S1"],
    ]);
    expect(await listSites(t.app, ctx("aWorker1"), { query: "Weg S1" })).toEqual([]);
  });

  it("eine andere Person sieht die Adresse nicht, nur weil jemand eingeplant ist", async () => {
    // Wanda ist nur auf S1 eingeplant (in 2 Tagen), nicht auf S2.
    expect(await getSite(t.app, ctx("aWorker2"), idOf("S1"))).toMatchObject({ street: "Weg S1" });
    expect(await getSite(t.app, ctx("aWorker2"), idOf("S2"))).toMatchObject({
      street: null,
      addressHidden: true,
    });
  });

  it("Büro sieht die Adresse immer", async () => {
    expect(await getSite(t.app, ctx("aOffice"), idOf("S3"))).toMatchObject({
      street: "Weg S3",
      addressHidden: false,
    });
  });
});

describe("Ansprechpartner, Leistungen, Material", () => {
  it("Ansprechpartner: Mitarbeitende nur bei Einteilung im Fenster, Büro immer; Ansehen protokolliert", async () => {
    expect(await siteContactsFor(t.app, ctx("aWorker1"), idOf("S1"))).toEqual([
      { id: expect.any(String), name: "Pat Beispiel", phone: "01234 567890" },
    ]);
    expect(await siteContactsFor(t.app, ctx("aWorker1"), idOf("S3"))).toEqual([]);
    expect(await siteContactsFor(t.app, ctx("aWorker2"), idOf("S1"))).toHaveLength(1);
    expect((await siteContactsFor(t.app, ctx("aOffice"), idOf("S3"))).map((c) => c.name)).toEqual([
      "Alex Probe",
    ]);
    const views = await t.owner
      .select({ details: auditLog.details })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "site_contact"), eq(auditLog.action, "view")));
    expect(views.length).toBeGreaterThan(0);
    expect(JSON.stringify(views)).not.toMatch(/Pat|Alex|01234/);
  });

  it("Leistungen in Belegreihenfolge, Mengen als Zahl, ohne Preise", async () => {
    const items = await siteItemsFor(t.app, ctx("aWorker2"), idOf("S1"));
    expect(items.map((i) => [i.position, i.quantity, i.unit])).toEqual([
      ["01.1", null, null],
      ["01.2", 10.25, "m²"],
    ]);
    expect(Object.keys(items[0] ?? {}).sort()).toEqual([
      "id",
      "position",
      "quantity",
      "shortText",
      "title",
      "unit",
    ]);
    expect(await siteItemsFor(t.app, ctx("aWorker2"), idOf("S2"))).toEqual([]);
  });

  it("Material alphabetisch mit Artikelbezug", async () => {
    const materials = await siteMaterialsFor(t.app, ctx("aWorker1"), idOf("S1"));
    expect(materials.map((m) => [m.name, m.materialExternalId, m.quantity, m.unit])).toEqual([
      ["Alpha Grund", "A1", null, null],
      ["Zeta Farbe", null, 2, "Eimer"],
    ]);
  });

  it("fremder Betrieb und ungültige Baustelle: leer", async () => {
    expect(await siteContactsFor(t.app, ctx("aOffice"), idOf("SB"))).toEqual([]);
    expect(await siteItemsFor(t.app, ctx("aOffice"), "kein-uuid")).toEqual([]);
  });

  it("verlangt das Recht, Baustellen zu sehen", async () => {
    const nobody = { ...ctx("aWorker1"), role: "unbekannt" as never };
    await expect(siteItemsFor(t.app, nobody, idOf("S1"))).rejects.toThrow(ForbiddenError);
  });
});
