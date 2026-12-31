import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  employeeLinks,
  employees,
  siteAssignments,
  siteContacts,
  siteItems,
  siteMaterials,
  sites,
} from "../src/schema";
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
const DENIED = /permission denied|row-level security/;

/** Heutiger Kalendertag in deutscher Zeit plus n Tage (`YYYY-MM-DD`), wie die Policy rechnet. */
const day = (offset: number) => {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
};

const read = <T>(key: SeedUserKey, fn: Parameters<TestDatabase["app"]["withTenant"]>[1]) =>
  t.app.withTenant(seedContext(key), fn) as Promise<T>;
const assignmentsOf = (key: SeedUserKey) =>
  read<{ e: string }[]>(key, (tx) => tx.select({ e: siteAssignments.externalId }).from(siteAssignments)).then(
    (rows) => rows.map((r) => r.e).sort(),
  );
const contactsOf = (key: SeedUserKey) =>
  read<{ e: string }[]>(key, (tx) => tx.select({ e: siteContacts.externalId }).from(siteContacts)).then(
    (rows) => rows.map((r) => r.e).sort(),
  );

beforeAll(async () => {
  t = await createTestDatabase();
  await t.owner.delete(sites);
  await t.owner.insert(sites).values([
    { tenantId: A, externalId: "S1", number: "1", name: "Aktiv 1" },
    { tenantId: A, externalId: "S2", number: "2", name: "Aktiv 2" },
    { tenantId: A, externalId: "S3", number: "3", name: "Aktiv 3" },
    { tenantId: A, externalId: "S4", number: "4", name: "Aktiv 4" },
    { tenantId: A, externalId: "SX", number: "9", name: "Inaktiv", active: false },
    { tenantId: B, externalId: "BS1", number: "1", name: "Aktiv B" },
  ]);
  await t.owner.insert(employees).values([
    { tenantId: A, externalId: "M1", firstName: "Willi", lastName: "Werker" },
    { tenantId: A, externalId: "M2", firstName: "Wanda", lastName: "Werkerin" },
    { tenantId: B, externalId: "M9", firstName: "Bernd", lastName: "Baustelle" },
  ]);
  await t.owner.insert(employeeLinks).values([
    { tenantId: A, userId: SEED.users.aWorker1.id, employeeExternalId: "M1" },
    { tenantId: A, userId: SEED.users.aWorker2.id, employeeExternalId: "M2" },
    { tenantId: B, userId: SEED.users.bWorker1.id, employeeExternalId: "M9" },
  ]);
  const assignment = (e: string, site: string, emp: string, from: number, to: number, tenantId = A) => ({
    tenantId,
    externalId: e,
    siteExternalId: site,
    employeeExternalId: emp,
    startDate: day(from),
    endDate: day(to),
  });
  await t.owner.insert(siteAssignments).values([
    assignment("E1", "S1", "M1", 0, 0),
    assignment("E2", "S2", "M2", 0, 0),
    assignment("E3", "S2", "M1", 20, 20), // außerhalb von heute bis +7
    assignment("E4", "S3", "M1", 5, 5), // innerhalb
    assignment("E5", "S4", "M2", -1, -1), // gestern vorbei
    assignment("E6", "S1", "M2", 8, 8), // genau 8 Tage voraus: noch nicht
    assignment("E9", "BS1", "M9", 0, 0, B),
  ]);
  const contact = (site: string, tenantId = A) => ({
    tenantId,
    externalId: `${site}:1`,
    siteExternalId: site,
    name: `Kontakt ${site}`,
    phone: "01234 567890",
  });
  await t.owner
    .insert(siteContacts)
    .values([contact("S1"), contact("S2"), contact("S3"), contact("S4"), contact("BS1", B)]);
  const item = (site: string, tenantId = A) => ({
    tenantId,
    externalId: `${site}-L1`,
    siteExternalId: site,
    position: "01.1",
    shortText: "Wand streichen",
    quantity: "12.5",
    unit: "m²",
    sortOrder: 0,
  });
  await t.owner.insert(siteItems).values([item("S1"), item("SX"), item("BS1", B)]);
  const material = (site: string, tenantId = A) => ({
    tenantId,
    externalId: `${site}:A1:`,
    siteExternalId: site,
    name: "Farbe",
  });
  await t.owner.insert(siteMaterials).values([material("S1"), material("SX"), material("BS1", B)]);
});
afterAll(async () => {
  await t?.close();
});

describe("site_assignments", () => {
  it("Büro, Geschäftsführung und Admin sehen alle Einteilungen des eigenen Betriebs, nie die fremden", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement"] as const) {
      expect(await assignmentsOf(key)).toEqual(["E1", "E2", "E3", "E4", "E5", "E6"]);
    }
    expect(await assignmentsOf("bOffice")).toEqual(["E9"]);
  });

  it("Baustelle sieht nur die eigene Einteilung", async () => {
    expect(await assignmentsOf("aWorker1")).toEqual(["E1", "E3", "E4"]);
    expect(await assignmentsOf("aWorker2")).toEqual(["E2", "E5", "E6"]);
    expect(await assignmentsOf("bWorker1")).toEqual(["E9"]);
  });

  it("Ohne Zuordnung zu einem Mitarbeiter sieht die Baustelle keine Einteilung", async () => {
    await t.owner.delete(employeeLinks).where(eq(employeeLinks.userId, SEED.users.aWorker2.id));
    try {
      expect(await assignmentsOf("aWorker2")).toEqual([]);
      expect(await contactsOf("aWorker2")).toEqual([]);
    } finally {
      await t.owner
        .insert(employeeLinks)
        .values({ tenantId: A, userId: SEED.users.aWorker2.id, employeeExternalId: "M2" });
    }
  });

  it("die App schreibt nie, der Job-Dienst nur im eigenen Betrieb", async () => {
    const row = {
      tenantId: A,
      externalId: "X",
      siteExternalId: "S1",
      employeeExternalId: "M1",
      startDate: day(0),
      endDate: day(0),
    };
    for (const key of ["aAdmin", "aOffice", "aWorker1"] as const) {
      await expectDbError(
        t.app.withTenant(seedContext(key), (tx) => tx.insert(siteAssignments).values(row)),
        DENIED,
      );
      await expectDbError(
        t.app.withTenant(seedContext(key), (tx) => tx.delete(siteAssignments)),
        DENIED,
      );
    }
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.insert(siteAssignments).values({ ...row, tenantId: B })),
      DENIED,
    );
    const deleted = await t.jobs.withTenant(A, (tx) =>
      tx.delete(siteAssignments).where(eq(siteAssignments.tenantId, B)).returning({ id: siteAssignments.id }),
    );
    expect(deleted).toEqual([]);
    await t.jobs.withTenant(A, (tx) => tx.insert(siteAssignments).values(row));
    await t.jobs.withTenant(A, (tx) => tx.delete(siteAssignments).where(eq(siteAssignments.externalId, "X")));
  });
});

describe("site_contacts", () => {
  it("Büro, Geschäftsführung und Admin sehen alle Ansprechpartner des eigenen Betriebs", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement"] as const) {
      expect(await contactsOf(key)).toEqual(["S1:1", "S2:1", "S3:1", "S4:1"]);
    }
    expect(await contactsOf("bOffice")).toEqual(["BS1:1"]);
  });

  it("Baustelle sieht Ansprechpartner nur für Baustellen mit eigener Einteilung heute bis heute+7", async () => {
    // Willi: heute S1, in 5 Tagen S3; S2 erst in 20 Tagen.
    expect(await contactsOf("aWorker1")).toEqual(["S1:1", "S3:1"]);
    // Wanda: heute S2; S4 war gestern; S1 erst in 8 Tagen.
    expect(await contactsOf("aWorker2")).toEqual(["S2:1"]);
    expect(await contactsOf("bWorker1")).toEqual(["BS1:1"]);
  });

  it("Ohne Einteilung gibt es keinen Kontakt, auch wenn andere auf der Baustelle sind", async () => {
    // S4 hat einen Kontakt, aber niemand ist heute oder bald dort eingeteilt.
    for (const key of ["aWorker1", "aWorker2"] as const) {
      expect(await contactsOf(key)).not.toContain("S4:1");
    }
  });

  it("die App schreibt nie", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) => tx.update(siteContacts).set({ phone: "1" })),
      DENIED,
    );
  });
});

describe("site_items und site_materials", () => {
  const itemsOf = (key: SeedUserKey) =>
    read<{ e: string }[]>(key, (tx) => tx.select({ e: siteItems.externalId }).from(siteItems)).then((rows) =>
      rows.map((r) => r.e).sort(),
    );
  const materialsOf = (key: SeedUserKey) =>
    read<{ e: string }[]>(key, (tx) => tx.select({ e: siteMaterials.externalId }).from(siteMaterials)).then(
      (rows) => rows.map((r) => r.e).sort(),
    );

  it("Büro sieht alle Leistungen und Material des eigenen Betriebs", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement"] as const) {
      expect(await itemsOf(key)).toEqual(["S1-L1", "SX-L1"]);
      expect(await materialsOf(key)).toEqual(["S1:A1:", "SX:A1:"]);
    }
    expect(await itemsOf("bOffice")).toEqual(["BS1-L1"]);
    expect(await materialsOf("bOffice")).toEqual(["BS1:A1:"]);
  });

  it("Baustelle sieht sie nur für aktive Baustellen des eigenen Betriebs, auch ohne Einteilung", async () => {
    for (const key of ["aWorker1", "aWorker2"] as const) {
      expect(await itemsOf(key)).toEqual(["S1-L1"]);
      expect(await materialsOf(key)).toEqual(["S1:A1:"]);
    }
    expect(await itemsOf("bWorker1")).toEqual(["BS1-L1"]);
  });

  it("die App schreibt nie", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.delete(siteItems)),
      DENIED,
    );
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.update(siteMaterials).set({ name: "x" })),
      DENIED,
    );
  });

  it("Job-Dienst ersetzt den Stand im eigenen Betrieb", async () => {
    await t.jobs.withTenant(A, (tx) =>
      tx.insert(siteItems).values({
        tenantId: A,
        externalId: "S2-L1",
        siteExternalId: "S2",
        position: "02.1",
        shortText: "Decke streichen",
        sortOrder: 1,
      }),
    );
    expect(await itemsOf("aOffice")).toEqual(["S1-L1", "S2-L1", "SX-L1"]);
    await t.jobs.withTenant(A, (tx) => tx.delete(siteItems).where(eq(siteItems.externalId, "S2-L1")));
    expect(await itemsOf("aOffice")).toEqual(["S1-L1", "SX-L1"]);
  });
});

describe("employees und employee_links", () => {
  const employeesOf = (key: SeedUserKey) =>
    read<{ e: string }[]>(key, (tx) => tx.select({ e: employees.externalId }).from(employees)).then((rows) =>
      rows.map((r) => r.e).sort(),
    );
  const linksOf = (key: SeedUserKey) =>
    read<{ u: string }[]>(key, (tx) =>
      tx.select({ u: employeeLinks.employeeExternalId }).from(employeeLinks),
    ).then((rows) => rows.map((r) => r.u).sort());

  it("Admin und Büro sehen die Mitarbeitenden des eigenen Betriebs, Geschäftsführung und Baustelle nicht", async () => {
    expect(await employeesOf("aAdmin")).toEqual(["M1", "M2"]);
    expect(await employeesOf("aOffice")).toEqual(["M1", "M2"]);
    expect(await employeesOf("bOffice")).toEqual(["M9"]);
    expect(await employeesOf("aManagement")).toEqual([]);
    expect(await employeesOf("aWorker1")).toEqual([]);
  });

  it("Zuordnung sehen Admin und Büro alle, die Person nur die eigene", async () => {
    expect(await linksOf("aOffice")).toEqual(["M1", "M2"]);
    expect(await linksOf("aWorker1")).toEqual(["M1"]);
    expect(await linksOf("aManagement")).toEqual([]);
    expect(await linksOf("bAdmin")).toEqual(["M9"]);
  });

  it("Admin und Büro setzen und lösen die Zuordnung, Baustelle und Geschäftsführung nicht", async () => {
    const link = { tenantId: A, userId: SEED.users.aManagement.id, employeeExternalId: "M3" };
    for (const key of ["aWorker1", "aManagement"] as const) {
      await expectDbError(
        t.app.withTenant(seedContext(key), (tx) => tx.insert(employeeLinks).values(link)),
        DENIED,
      );
    }
    await t.app.withTenant(seedContext("aOffice"), (tx) => tx.insert(employeeLinks).values(link));
    expect(await linksOf("aAdmin")).toEqual(["M1", "M2", "M3"]);
    const own = await t.app.withTenant(seedContext("aWorker1"), (tx) =>
      tx
        .delete(employeeLinks)
        .where(eq(employeeLinks.employeeExternalId, "M3"))
        .returning({ id: employeeLinks.id }),
    );
    expect(own).toEqual([]);
    await t.app.withTenant(seedContext("aAdmin"), (tx) =>
      tx.delete(employeeLinks).where(eq(employeeLinks.employeeExternalId, "M3")),
    );
    expect(await linksOf("aAdmin")).toEqual(["M1", "M2"]);
  });

  it("keine Zuordnung zu Konten oder in Betriebe, die nicht der eigene sind", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx
          .insert(employeeLinks)
          .values({ tenantId: A, userId: SEED.users.bWorker1.id, employeeExternalId: "M5" }),
      ),
      DENIED,
    );
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) =>
        tx
          .insert(employeeLinks)
          .values({ tenantId: B, userId: SEED.users.bWorker1.id, employeeExternalId: "M5" }),
      ),
      DENIED,
    );
  });

  it("ein Mitarbeiter gehört zu höchstens einer Person und umgekehrt", async () => {
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) =>
        tx
          .insert(employeeLinks)
          .values({ tenantId: A, userId: SEED.users.aManagement.id, employeeExternalId: "M1" }),
      ),
      /unique|duplicate/,
    );
    await expectDbError(
      t.app.withTenant(seedContext("aOffice"), (tx) =>
        tx
          .insert(employeeLinks)
          .values({ tenantId: A, userId: SEED.users.aWorker1.id, employeeExternalId: "M7" }),
      ),
      /unique|duplicate/,
    );
  });

  it("Job-Dienst liest Verknüpfungen nur im eigenen Betrieb und ändert sie nie", async () => {
    const links = (tenantId: string) =>
      t.jobs.withTenant(tenantId, (tx) =>
        tx
          .select({ tenantId: employeeLinks.tenantId, employee: employeeLinks.employeeExternalId })
          .from(employeeLinks),
      );
    const own = await links(A);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((l) => l.tenantId === A)).toBe(true);
    expect((await links(B)).every((l) => l.tenantId === B)).toBe(true);
    await expectDbError(
      t.jobs.withTenant(A, (tx) => tx.delete(employeeLinks)),
      DENIED,
    );
  });

  it("Job-Dienst schreibt Mitarbeitende nur im eigenen Betrieb", async () => {
    await expectDbError(
      t.jobs.withTenant(A, (tx) =>
        tx.insert(employees).values({ tenantId: B, externalId: "X", firstName: "X", lastName: "X" }),
      ),
      DENIED,
    );
    await expectDbError(
      t.app.withTenant(seedContext("aAdmin"), (tx) => tx.delete(employees)),
      DENIED,
    );
  });
});
