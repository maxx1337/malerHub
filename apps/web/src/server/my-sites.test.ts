import { employeeLinks, siteAssignments, sites } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, berlinToday } from "@/modules/site-plan";
import { loadMyWeek } from "./my-sites";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const NOW = new Date();
const today = berlinToday(NOW);

beforeAll(async () => {
  t = await createTestDatabase();
  await t.owner.delete(sites);
  await t.owner.insert(sites).values([
    {
      tenantId: A,
      externalId: "S1",
      number: "1",
      name: "Heute-Baustelle",
      street: "Weg 1",
      city: "Musterstadt",
    },
    { tenantId: A, externalId: "S2", number: "2", name: "Spaeter", street: "Weg 2", city: "Musterstadt" },
  ]);
  await t.owner.insert(employeeLinks).values({
    tenantId: A,
    userId: SEED.users.aWorker1.id,
    employeeExternalId: "M1",
  });
  const a = (e: string, site: string, from: number, to = from) => ({
    tenantId: A,
    externalId: e,
    siteExternalId: site,
    employeeExternalId: "M1",
    startDate: addDays(today, from),
    endDate: addDays(today, to),
  });
  await t.owner.insert(siteAssignments).values([a("E1", "S1", 0), a("E2", "S2", 3), a("E3", "S2", 9)]);
});
afterAll(async () => {
  await t?.close();
});

describe("loadMyWeek", () => {
  it("liefert die eigene Einteilung der nächsten sieben Tage", async () => {
    const week = await loadMyWeek(t.app, seedContext("aWorker1"), 7, NOW);
    expect(week.status).toBe("ok");
    if (week.status !== "ok") return;
    expect(week.range).toEqual({ from: today, to: addDays(today, 6) });
    expect(week.assignments.map((x) => x.siteName)).toEqual(["Heute-Baustelle", "Spaeter"]);
    expect(week.assignments[0]?.address?.street).toBe("Weg 1");
  });

  it("Konto ohne Zuordnung: Zustand unlinked, keine Einträge", async () => {
    expect(await loadMyWeek(t.app, seedContext("aWorker2"), 7, NOW)).toEqual({ status: "unlinked" });
  });

  it("Datenbankfehler wird zum Zustand error statt die Seite zu stören", async () => {
    const broken = {
      withTenant: () => Promise.reject(new Error("kaputt")),
    } as unknown as typeof t.app;
    expect(await loadMyWeek(broken, seedContext("aWorker1"), 7, NOW)).toEqual({ status: "error" });
  });
});
