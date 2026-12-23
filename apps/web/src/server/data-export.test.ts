import { randomUUID } from "node:crypto";
import {
  auditLog,
  employeeLinks,
  inboxReads,
  reminders,
  reports,
  sessions,
  siteAssignments,
  sites,
  userPermissions,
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
import { saveDriver } from "@/modules/license-check/service";
import { setPushMute } from "@/modules/push-mutes";
import { createReport } from "@/modules/reports/service";
import { myDataExport } from "./data-export";

let t: TestDatabase;
const ctx = (key: SeedUserKey) => seedContext(key);

async function session(key: SeedUserKey): Promise<string> {
  const user = SEED.users[key];
  const [row] = await t.owner
    .insert(sessions)
    .values({
      tenantId: SEED.tenants[user.tenant].id,
      userId: user.id,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    .returning({ id: sessions.id });
  return row?.id ?? "";
}

const report = (key: SeedUserKey, text: string) =>
  createReport(t.app, ctx(key), {
    kind: "material",
    text,
    siteId: null,
    idempotencyKey: randomUUID(),
    photo: null,
  });

beforeAll(async () => {
  t = await createTestDatabase();
  await saveDriver(t.app, ctx("aOffice"), { userId: SEED.users.aWorker1.id, requiredClasses: ["B", "BE"] });
  await report("aWorker1", "Abdeckfolie fehlt");
  await report("aWorker2", "Leiter kaputt");
  await setPushMute(t.app, ctx("aWorker1"), "announcements", true);
  await setPushMute(t.app, ctx("aWorker2"), "reports-done", true);
});
afterAll(async () => {
  await t?.close();
});

describe("myDataExport", () => {
  it("enthält nur eigene Daten: Konto, Führerscheinkontrolle, eigene Meldungen; protokolliert", async () => {
    const data = await myDataExport(t.app, ctx("aWorker1"), await session("aWorker1"));
    expect(data?.person).toEqual({
      name: "Willi Werker",
      email: "aworker1@example.test",
      rolle: expect.any(String),
      betrieb: SEED.tenants.a.name,
    });
    expect(data?.anmeldung.angemeldeteGeraete).toBe(1);
    expect(data?.anmeldung.benachrichtigungenAus).toEqual(["announcements"]);
    expect(data?.fuehrerscheinkontrolle?.erforderlicheKlassen).toEqual(["B", "BE"]);
    expect(data?.fuehrerscheinkontrolle?.kontrollen).toEqual([expect.objectContaining({ status: "offen" })]);
    expect(data?.meldungen).toEqual([
      expect.objectContaining({ art: "Material fehlt", text: "Abdeckfolie fehlt", status: "offen" }),
    ]);
    expect(JSON.stringify(data)).not.toContain("Leiter kaputt");

    const audit = await t.owner
      .select({ actor: auditLog.actorUserId, entityId: auditLog.entityId, details: auditLog.details })
      .from(auditLog)
      .where(and(eq(auditLog.action, "export"), eq(auditLog.entityType, "user")));
    expect(audit).toEqual([{ actor: SEED.users.aWorker1.id, entityId: SEED.users.aWorker1.id, details: {} }]);
  });

  it("Büro bekommt nur die eigenen Meldungen, nicht die des Betriebs", async () => {
    const data = await myDataExport(t.app, ctx("aOffice"), await session("aOffice"));
    expect(data?.meldungen).toEqual([]);
    expect(data?.fuehrerscheinkontrolle).toBeNull();
  });

  it("anderer Betrieb sieht nichts aus Betrieb A", async () => {
    const data = await myDataExport(t.app, ctx("bWorker1"), await session("bWorker1"));
    expect(data?.meldungen).toEqual([]);
    expect(JSON.stringify(data)).not.toContain("Abdeckfolie");
  });
});

describe("myDataExport: WinWorker-Zuordnung und Einteilung", () => {
  it("enthält die eigene Zuordnung und Einteilung, nie die anderer Personen oder Betriebe", async () => {
    const A = SEED.tenants.a.id;
    const [site] = await t.owner
      .insert(sites)
      .values({ tenantId: A, externalId: "EX-S1", number: "77", name: "Export-Baustelle" })
      .returning({ id: sites.id });
    await t.owner.insert(employeeLinks).values([
      { tenantId: A, userId: SEED.users.aWorker1.id, employeeExternalId: "EX-M1" },
      { tenantId: A, userId: SEED.users.aWorker2.id, employeeExternalId: "EX-M2" },
    ]);
    const base = { tenantId: A, siteExternalId: "EX-S1", startDate: "2027-01-11", endDate: "2027-01-12" };
    await t.owner.insert(siteAssignments).values([
      { ...base, externalId: "EX-E1", employeeExternalId: "EX-M1" },
      { ...base, externalId: "EX-E2", employeeExternalId: "EX-M2", startDate: "2027-02-01" },
    ]);
    try {
      const data = await myDataExport(t.app, ctx("aWorker1"), await session("aWorker1"));
      expect(data?.winworker).toEqual({
        mitarbeiterSchluessel: "EX-M1",
        zugeordnetSeit: expect.any(String),
        einteilung: [{ baustelle: "77 – Export-Baustelle", von: "2027-01-11", bis: "2027-01-12" }],
      });
      expect(JSON.stringify(data)).not.toContain("EX-M2");
      // Nicht zugeordnet: kein Abschnitt, keine fremde Einteilung (auch nicht für Büro mit Lesezugriff auf alles).
      expect((await myDataExport(t.app, ctx("aOffice"), await session("aOffice")))?.winworker).toBeNull();
      expect((await myDataExport(t.app, ctx("bWorker1"), await session("bWorker1")))?.winworker).toBeNull();
    } finally {
      await t.owner.delete(siteAssignments);
      await t.owner.delete(employeeLinks);
      await t.owner.delete(sites).where(eq(sites.id, site?.id ?? ""));
    }
  });
});

describe("myDataExport: Zuständigkeiten", () => {
  it("enthält eigene Zuständigkeiten (ADR 0031), nicht die anderer Personen", async () => {
    await t.owner.insert(userPermissions).values([
      { tenantId: SEED.tenants.a.id, userId: SEED.users.aWorker1.id, permission: "license.review" },
      { tenantId: SEED.tenants.a.id, userId: SEED.users.aWorker2.id, permission: "announcements.manage" },
    ]);
    try {
      const data = await myDataExport(t.app, ctx("aWorker1"), await session("aWorker1"));
      expect(data?.zustaendigkeiten).toEqual(["Führerscheinkontrolle: Fotos prüfen"]);
      const other = await myDataExport(t.app, ctx("aWorker2"), await session("aWorker2"));
      expect(other?.zustaendigkeiten).toEqual(["Aushänge schreiben"]);
      const none = await myDataExport(t.app, ctx("aOffice"), await session("aOffice"));
      expect(none?.zustaendigkeiten).toEqual([]);
    } finally {
      await t.owner.delete(userPermissions);
    }
  });
});

describe("myDataExport: Status, Erinnerungen, zuletzt angesehen", () => {
  it("nennt „in Arbeit“ und enthält nur eigene Erinnerungen und Zeitpunkte, ohne fremden Text", async () => {
    const A = SEED.tenants.a.id;
    const own = SEED.users.aWorker1.id;
    const other = SEED.users.aWorker2.id;
    const [mine] = await t.owner.select({ id: reports.id }).from(reports).where(eq(reports.createdBy, own));
    const reportId = mine?.id ?? "";
    await t.owner.update(reports).set({ status: "in_progress" }).where(eq(reports.createdBy, own));
    await t.owner.insert(reminders).values([
      { tenantId: A, userId: own, reportId, remindAt: new Date("2027-01-05T06:00:00Z") },
      { tenantId: A, userId: other, reportId, remindAt: new Date("2027-02-05T06:00:00Z") },
    ]);
    await t.owner.insert(inboxReads).values([
      { tenantId: A, userId: own, inbox: "announcements", seenAt: new Date("2027-01-01T08:00:00Z") },
      { tenantId: A, userId: other, inbox: "reports", seenAt: new Date("2027-01-02T08:00:00Z") },
    ]);
    const data = await myDataExport(t.app, ctx("aWorker1"), await session("aWorker1"));
    expect(data?.meldungen).toEqual([expect.objectContaining({ status: "in Arbeit" })]);
    expect(data?.erinnerungen).toEqual([
      {
        zeitpunkt: "2027-01-05T06:00:00.000Z",
        angelegt: expect.any(String),
        meldung: "Material fehlt",
        baustelle: null,
      },
    ]);
    expect(data?.zuletztAngesehen).toEqual([{ bereich: "Aushänge", zeitpunkt: "2027-01-01T08:00:00.000Z" }]);
    expect(JSON.stringify(data)).not.toContain("Leiter kaputt");
  });
});
