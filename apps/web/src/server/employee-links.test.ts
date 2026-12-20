import { ForbiddenError } from "@malerhub/auth";
import { auditLog, employeeLinks, employees, users } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listEmployeeLinks, nameKey, setEmployeeLink, suggestEmployee } from "./employee-links";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const office = seedContext("aOffice");
const admin = seedContext("aAdmin");
const worker1 = SEED.users.aWorker1.id;
const worker2 = SEED.users.aWorker2.id;

beforeAll(async () => {
  t = await createTestDatabase();
});
beforeEach(async () => {
  await t.owner.delete(employeeLinks);
  await t.owner.delete(employees);
  await t.owner.insert(employees).values([
    { tenantId: A, externalId: "M1", firstName: "Willi", lastName: "Werker", personnelNumber: "7" },
    { tenantId: A, externalId: "M2", firstName: "Wanda", lastName: "Werkerin" },
    { tenantId: A, externalId: "M3", firstName: "Kim", lastName: "Muster" },
  ]);
});
afterAll(async () => {
  await t?.close();
});

const linksOf = () =>
  t.owner
    .select({ userId: employeeLinks.userId, employee: employeeLinks.employeeExternalId })
    .from(employeeLinks);

describe("Namensvorschlag", () => {
  it("vergleicht ohne Groß-/Kleinschreibung, mit aufgelösten Umlauten und freier Wortreihenfolge", () => {
    expect(nameKey("Sven  Krüger")).toBe(nameKey("krueger, sven"));
    expect(nameKey("")).toBe("");
  });

  it("schlägt nur bei genau einem freien Treffer vor", () => {
    const free = [
      { externalId: "M1", firstName: "Sven", lastName: "Krüger" },
      { externalId: "M2", firstName: "Anna", lastName: "Wolf" },
    ];
    expect(suggestEmployee("Sven Krüger", free)).toBe("M1");
    expect(
      suggestEmployee("Sven Krüger", [...free, { externalId: "M3", firstName: "sven", lastName: "krueger" }]),
    ).toBeNull();
    expect(suggestEmployee("Unbekannt Person", free)).toBeNull();
    expect(suggestEmployee("   ", free)).toBeNull();
  });
});

describe("listEmployeeLinks", () => {
  it("liefert Mitarbeiter mit Personalnummer, Zuordnungen und Vorschläge (nur für freie Mitarbeiter)", async () => {
    await t.owner.update(users).set({ displayName: "Kim Muster" }).where(eq(users.id, worker2));
    await t.owner.insert(employeeLinks).values({ tenantId: A, userId: worker1, employeeExternalId: "M1" });
    const data = await listEmployeeLinks(t.app, office, [
      { id: worker1, displayName: "Willi Werker" },
      { id: worker2, displayName: "Kim Muster" },
    ]);
    expect(data.options.map((o) => [o.externalId, o.label, o.linkedUserId])).toEqual([
      ["M3", "Kim Muster", null],
      ["M1", "Willi Werker (Nr. 7)", worker1],
      ["M2", "Wanda Werkerin", null],
    ]);
    expect(data.linkByUser).toEqual({ [worker1]: "M1" });
    // Willi hat schon eine Zuordnung: kein Vorschlag. Kim passt zu M3.
    expect(data.suggestions).toEqual({ [worker2]: "M3" });
  });

  it("Geschäftsführung und Baustelle haben keinen Zugriff", async () => {
    for (const key of ["aManagement", "aWorker1"] as const) {
      await expect(listEmployeeLinks(t.app, seedContext(key), [])).rejects.toThrow(ForbiddenError);
    }
  });
});

describe("setEmployeeLink", () => {
  it("ordnet zu, protokolliert nur IDs und ersetzt eine bestehende Zuordnung", async () => {
    expect(await setEmployeeLink(t.app, office, worker1, "M1")).toEqual({ ok: true });
    expect(await linksOf()).toEqual([{ userId: worker1, employee: "M1" }]);
    expect(await setEmployeeLink(t.app, admin, worker1, "M2")).toEqual({ ok: true });
    expect(await linksOf()).toEqual([{ userId: worker1, employee: "M2" }]);
    const entries = await t.owner.select().from(auditLog).where(eq(auditLog.entityId, worker1));
    const mine = entries.filter((e) => e.entityType === "employee_link");
    expect(mine.map((e) => e.action).sort()).toEqual(["create", "update"]);
    expect(JSON.stringify(mine.map((e) => e.details))).not.toMatch(/Willi|Werker/);
  });

  it("ein Mitarbeiter gehört höchstens einer Person", async () => {
    await setEmployeeLink(t.app, office, worker1, "M1");
    expect(await setEmployeeLink(t.app, office, worker2, "M1")).toMatchObject({ ok: false });
    expect(await linksOf()).toEqual([{ userId: worker1, employee: "M1" }]);
  });

  it("unbekannter Mitarbeiter, fremder Betrieb, Büro nie bei Admins", async () => {
    expect(await setEmployeeLink(t.app, office, worker1, "M404")).toMatchObject({ ok: false });
    expect(await setEmployeeLink(t.app, admin, SEED.users.bWorker1.id, "M1")).toMatchObject({ ok: false });
    expect(await setEmployeeLink(t.app, office, SEED.users.aAdmin.id, "M1")).toMatchObject({ ok: false });
    expect(await linksOf()).toEqual([]);
  });

  it("löst die Zuordnung und protokolliert das Löschen; ohne Zuordnung nichts", async () => {
    await setEmployeeLink(t.app, office, worker1, "M1");
    expect(await setEmployeeLink(t.app, office, worker1, null)).toEqual({ ok: true });
    expect(await linksOf()).toEqual([]);
    expect(await setEmployeeLink(t.app, office, worker1, null)).toEqual({ ok: true });
    const deletes = (await t.owner.select().from(auditLog).where(eq(auditLog.entityId, worker1))).filter(
      (e) => e.entityType === "employee_link" && e.action === "delete",
    );
    expect(deletes).toHaveLength(1);
  });

  it("Geschäftsführung und Baustelle dürfen nicht zuordnen", async () => {
    for (const key of ["aManagement", "aWorker1"] as const) {
      await expect(setEmployeeLink(t.app, seedContext(key), worker2, "M1")).rejects.toThrow(ForbiddenError);
    }
  });
});
