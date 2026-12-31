import { randomUUID } from "node:crypto";
import {
  employeeLinks,
  employees,
  importRuns,
  importStagingRows,
  pushSubscriptions,
  siteAssignments,
} from "@malerhub/db";
import {
  createTestDatabase,
  disableQuietHours,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import { addDays, berlinToday } from "@/modules/site-plan";
import type { PushSender } from "./push-delivery";
import { runWinworkerApply } from "./winworker-apply";
import {
  IMPORT_HELD_MESSAGE,
  notifyPlanChanged,
  PLAN_CHANGED_MESSAGE,
  runImportNotices,
} from "./winworker-notices";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const day = berlinToday();
const sent: { to: string | undefined; message: PushMessage }[] = [];
const push: PushSender = async (subs, message) => {
  for (const s of subs) sent.push({ to: s.endpoint.split("/").pop(), message });
  return { sent: subs.length, expired: [] };
};

beforeAll(async () => {
  t = await createTestDatabase();
  await disableQuietHours(t);
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  sent.length = 0;
  for (const table of [importRuns, employeeLinks, siteAssignments, employees, pushSubscriptions])
    await t.owner.delete(table);
  for (const key of ["aAdmin", "aOffice", "aWorker1", "aWorker2", "bAdmin", "bWorker1"] as const)
    await subscribe(key);
});

const subscribe = (key: SeedUserKey) =>
  t.owner.insert(pushSubscriptions).values({
    tenantId: seedContext(key).tenantId,
    userId: SEED.users[key].id,
    endpoint: `https://push.example.test/${key}`,
    p256dh: "p",
    auth: "a",
  });

let offset = 0;
async function run(entity: "assignments" | "customers", rows: Record<string, unknown>[], held = false) {
  offset += 1;
  const [row] = await t.owner
    .insert(importRuns)
    .values({
      tenantId: A,
      runId: randomUUID(),
      entity,
      chunksTotal: 1,
      status: held ? "held" : "complete",
      completedAt: new Date(Date.now() + offset),
    })
    .returning({ id: importRuns.id });
  if (rows.length > 0)
    await t.owner.insert(importStagingRows).values(
      rows.map((data) => ({
        tenantId: A,
        importRunId: row?.id ?? "",
        externalId: String(data.externalId),
        data,
      })),
    );
  return row?.id ?? "";
}
const entry = (externalId: string, employee: string, site: string, start: string, end = start) => ({
  externalId,
  siteExternalId: site,
  employeeExternalId: employee,
  startDate: start,
  endDate: end,
});

describe("Einsatzplan geändert", () => {
  const changed: string[][] = [];
  const apply = async (rows: Record<string, unknown>[]) => {
    changed.length = 0;
    await run("assignments", rows);
    await runWinworkerApply(t.jobs, {
      onPlanChanged: async (_tenantId, ids) => {
        changed.push([...ids].sort());
      },
    });
    return changed;
  };

  it("meldet nur Personen, deren heute oder morgen anders ist; nicht beim ersten Stand", async () => {
    const plan = [
      entry("E1", "M1", "S1", day),
      entry("E2", "M2", "S1", day, addDays(day, 5)),
      entry("E3", "M3", "S1", addDays(day, 1)),
      entry("E4", "M4", "S1", addDays(day, 2)),
    ];
    expect(await apply(plan)).toEqual([]);
    expect(await apply(plan)).toEqual([]);
    // Anderer Schnitt, gleiche Tage: M2 merkt nichts. M4 ist erst übermorgen dran.
    expect(
      await apply([
        entry("E1", "M1", "S2", day),
        entry("E2a", "M2", "S1", day),
        entry("E2b", "M2", "S1", addDays(day, 1), addDays(day, 9)),
        entry("E4", "M4", "S2", addDays(day, 2)),
        entry("E5", "M5", "S1", addDays(day, 1)),
      ]),
    ).toEqual([["M1", "M3", "M5"]]);
  });

  it("Push nur an die verknüpften Personen, ohne Baustelle; Fehler brechen die Übernahme nicht ab", async () => {
    await t.owner.insert(employees).values(
      ["M1", "M2"].map((externalId) => ({
        tenantId: A,
        externalId,
        firstName: externalId,
        lastName: "Test",
      })),
    );
    await t.owner.insert(employeeLinks).values([
      { tenantId: A, userId: SEED.users.aWorker1.id, employeeExternalId: "M1" },
      { tenantId: A, userId: SEED.users.aWorker2.id, employeeExternalId: "M2" },
    ]);
    const deps = { jobs: t.jobs, push };
    expect(await notifyPlanChanged(deps, A, ["M1", "ohne Konto"])).toBe(1);
    expect(sent).toEqual([{ to: "aWorker1", message: PLAN_CHANGED_MESSAGE }]);
    expect(await notifyPlanChanged(deps, SEED.tenants.b.id, ["M1"])).toBe(0);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken: PushSender = async () => {
      throw new Error("M1 kaputt");
    };
    expect(await notifyPlanChanged({ jobs: t.jobs, push: broken }, A, ["M1"])).toBe(0);
    expect(String(warn.mock.calls)).not.toContain("M1");
    warn.mockRestore();
  });
});

describe("Import wartet auf Freigabe", () => {
  it("informiert nur Admins des Betriebs, einmal; ältere nicht", async () => {
    await run("customers", [], true);
    const old = await run("customers", [], true);
    await t.owner
      .update(importRuns)
      .set({ completedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(eq(importRuns.id, old));
    const both = await Promise.all([
      runImportNotices({ jobs: t.jobs, push }),
      runImportNotices({ jobs: t.jobs, push }),
    ]);
    expect(both.reduce((n, s) => n + s.held, 0)).toBe(1);
    expect(sent).toEqual([{ to: "aAdmin", message: IMPORT_HELD_MESSAGE }]);
    expect(await runImportNotices({ jobs: t.jobs, push })).toEqual({ held: 0, pushed: 0 });
  });
});
