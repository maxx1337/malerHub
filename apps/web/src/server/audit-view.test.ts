import { auditLog } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isAuditPeriod, listAuditLog } from "./audit-view";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const B = SEED.tenants.b.id;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 8, minute));

beforeAll(async () => {
  t = await createTestDatabase();
  await t.owner.delete(auditLog);
  await t.owner.insert(auditLog).values([
    {
      tenantId: A,
      actorUserId: SEED.users.aOffice.id,
      action: "view",
      entityType: "report",
      occurredAt: at(1),
    },
    {
      tenantId: A,
      actorUserId: SEED.users.aAdmin.id,
      action: "delete",
      entityType: "announcement",
      occurredAt: at(2),
    },
    { tenantId: A, actorUserId: null, action: "create", entityType: "license_driver", occurredAt: at(3) },
    {
      tenantId: B,
      actorUserId: SEED.users.bAdmin.id,
      action: "view",
      entityType: "report",
      occurredAt: at(4),
    },
  ]);
});
afterAll(async () => {
  await t?.close();
});

/** Ohne die Einträge, die das Ansehen des Protokolls selbst erzeugt. */
const entries = async (opts: Parameters<typeof listAuditLog>[2] = {}) =>
  (await listAuditLog(t.app, seedContext("aAdmin"), opts)).rows
    .filter((r) => r.entityType !== "audit_log")
    .map((r) => r.entityType);

describe("Protokoll", () => {
  it("nur Admin, nur eigener Betrieb, neueste zuerst", async () => {
    await expect(listAuditLog(t.app, seedContext("aOffice"), {})).rejects.toThrow();
    expect(await entries()).toEqual(["license_driver", "announcement", "report"]);
  });

  it("sortiert nach Zeitpunkt, Person, Bereich und Aktion (nach deutschem Namen)", async () => {
    expect(await entries({ sort: "zeit", descending: false })).toEqual([
      "report",
      "announcement",
      "license_driver",
    ]);
    // Alex Admin, Bea Büro, ohne Person am Ende.
    expect(await entries({ sort: "wer" })).toEqual(["announcement", "report", "license_driver"]);
    // Aushang, Fahrer, Meldungen.
    expect(await entries({ sort: "bereich" })).toEqual(["announcement", "license_driver", "report"]);
    // angelegt, angesehen, gelöscht.
    expect(await entries({ sort: "aktion" })).toEqual(["license_driver", "report", "announcement"]);
    expect(await entries({ sort: "aktion", descending: true })).toEqual([
      "announcement",
      "report",
      "license_driver",
    ]);
  });

  it("Zeitraum: nur Einträge der letzten Tage, unbekannte Werte gelten nicht", async () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000);
    const add = (entityType: string, occurredAt: Date) =>
      t.owner.insert(auditLog).values({ tenantId: A, action: "view", entityType, occurredAt });
    await add("customer", hoursAgo(2));
    await add("tenant", hoursAgo(5 * 24));
    // Die festen Einträge vom 1.12.2026 zählen je nach Kalendertag zu den letzten 30 Tagen.
    const added = async (period: "1" | "7" | "30") =>
      (await entries({ period })).filter((e) => e === "customer" || e === "tenant");
    expect(await added("1")).toEqual(["customer"]);
    expect(await added("7")).toEqual(["customer", "tenant"]);
    expect(await added("30")).toEqual(["customer", "tenant"]);
    await t.owner.delete(auditLog).where(inArray(auditLog.entityType, ["customer", "tenant"]));
    expect([isAuditPeriod("7"), isAuditPeriod("8"), isAuditPeriod("toString")]).toEqual([true, false, false]);
  });

  it("filtert und protokolliert das Ansehen ohne Inhalte", async () => {
    expect(await entries({ action: "view" })).toEqual(["report"]);
    const views = await t.owner
      .select({ details: auditLog.details })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "audit_log"), eq(auditLog.tenantId, A)));
    expect(views.map((v) => v.details)).toContainEqual({ page: 1, filterAction: "view" });
  });
});
