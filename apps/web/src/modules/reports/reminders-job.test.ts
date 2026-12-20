import { randomUUID } from "node:crypto";
import { pushQuietHours, pushSubscriptions, reminders, reports, sites } from "@malerhub/db";
import {
  createTestDatabase,
  disableQuietHours,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import type { PushSender } from "@/server/push-delivery";
import { REMINDER_MESSAGE, runRemindersTick } from "./reminders-job";
import { clearReminder, createReport, myReminders, setReminder, setReportStatus } from "./service";

const A = SEED.tenants.a.id;
let t: TestDatabase;
let site = "";
const ctx = (key: SeedUserKey) => seedContext(key);
// Mittwoch, 16.12.2026, 14:30 Berlin
const NOW = new Date("2026-12-16T13:30:00Z");

async function newReport(key: SeedUserKey, siteId: string | null = site): Promise<string> {
  const text = `Meldung ${randomUUID()}`;
  await createReport(t.app, ctx(key), {
    kind: "material",
    text,
    siteId,
    idempotencyKey: randomUUID(),
    photo: null,
  });
  const [row] = await t.owner.select({ id: reports.id }).from(reports).where(eq(reports.text, text));
  if (!row) throw new Error("keine Meldung");
  return row.id;
}

const subscribe = (key: SeedUserKey) =>
  t.owner.insert(pushSubscriptions).values({
    tenantId: SEED.tenants[SEED.users[key].tenant].id,
    userId: SEED.users[key].id,
    endpoint: `https://push.example.test/${key}`,
    p256dh: "p",
    auth: "a",
  });

function pushFake() {
  const sent: { endpoint: string; message: PushMessage }[] = [];
  const push: PushSender = async (subs, message) => {
    for (const s of subs) sent.push({ endpoint: s.endpoint, message });
    return { sent: subs.length, expired: [] };
  };
  return { sent, push };
}

/** Fälligkeit direkt setzen (Test): als wäre die Zeit vergangen. */
const makeDue = (reportId: string, at = new Date(NOW.getTime() - 60_000)) =>
  t.owner.update(reminders).set({ remindAt: at }).where(eq(reminders.reportId, reportId));
const count = async () => (await t.owner.select({ id: reminders.id }).from(reminders)).length;

beforeAll(async () => {
  t = await createTestDatabase();
  await disableQuietHours(t);
  const [row] = await t.owner
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.tenantId, A), eq(sites.externalId, "seed-S1")));
  if (!row) throw new Error("Seed-Baustelle fehlt");
  site = row.id;
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(reports);
  await t.owner.delete(pushSubscriptions);
});

describe("Erinnerung setzen und entfernen", () => {
  it("setzt, ersetzt (eine je Person und Meldung) und entfernt", async () => {
    const id = await newReport("aWorker1");
    const first = await setReminder(t.app, ctx("aWorker1"), { reportId: id, preset: "1h" }, NOW);
    expect(first.ok && first.data.remindAt.toISOString()).toBe("2026-12-16T14:30:00.000Z");
    await setReminder(t.app, ctx("aWorker1"), { reportId: id, preset: "tomorrow" }, NOW);
    expect(await count()).toBe(1);
    const mine = await myReminders(t.app, ctx("aWorker1"), [id]);
    expect(mine.get(id)?.toISOString()).toBe("2026-12-17T06:00:00.000Z");
    // Andere Person sieht fremde Erinnerung nicht.
    expect((await myReminders(t.app, ctx("aOffice"), [id])).size).toBe(0);
    await clearReminder(t.app, ctx("aWorker1"), id);
    expect(await count()).toBe(0);
  });

  it("nicht für fremde (unsichtbare) oder erledigte Meldungen", async () => {
    const id = await newReport("aWorker1");
    const foreign = await setReminder(t.app, ctx("aWorker2"), { reportId: id, preset: "1h" }, NOW);
    expect(foreign.ok).toBe(false);
    await setReportStatus(t.app, ctx("aOffice"), { reportId: id, status: "done" });
    expect((await setReminder(t.app, ctx("aOffice"), { reportId: id, preset: "1h" }, NOW)).ok).toBe(false);
  });

  it("Erledigen löscht die eigene Erinnerung des Büros", async () => {
    const id = await newReport("aWorker1");
    await setReminder(t.app, ctx("aOffice"), { reportId: id, preset: "3d" });
    expect(await count()).toBe(1);
    await setReportStatus(t.app, ctx("aOffice"), { reportId: id, status: "done" });
    expect(await count()).toBe(0);
  });
});

describe("Job Erinnerungen", () => {
  it("fällig: Push ohne Inhalt und gelöscht; nicht fällig: bleibt; zweiter Lauf ohne Doppel-Push", async () => {
    await subscribe("aOffice");
    await subscribe("aWorker1");
    const dueOffice = await newReport("aWorker1");
    const later = await newReport("aWorker1");
    const noSite = await newReport("aWorker1", null);
    await setReminder(t.app, ctx("aOffice"), { reportId: dueOffice, preset: "1h" }, NOW);
    await setReminder(t.app, ctx("aOffice"), { reportId: later, preset: "3d" }, NOW);
    await setReminder(t.app, ctx("aWorker1"), { reportId: noSite, preset: "1h" }, NOW);
    await makeDue(dueOffice);
    await makeDue(noSite);
    const { sent, push } = pushFake();

    const [first, second] = await Promise.all([
      runRemindersTick({ jobs: t.jobs, push, now: () => NOW }),
      runRemindersTick({ jobs: t.jobs, push, now: () => NOW }),
    ]);
    expect(first.due + second.due).toBe(2);
    expect(sent.map((s) => [s.endpoint, s.message]).sort()).toEqual([
      ["https://push.example.test/aOffice", REMINDER_MESSAGE("2026-041", `/meldungen/alle?m=${dueOffice}`)],
      ["https://push.example.test/aWorker1", REMINDER_MESSAGE(null, "/meldungen")],
    ]);
    expect(JSON.stringify(sent.map((s) => s.message))).not.toMatch(/Meldung [0-9a-f]{8}-|Willi|Bea/);
    expect(await count()).toBe(1);

    const again = await runRemindersTick({ jobs: t.jobs, push, now: () => NOW });
    expect(again.due).toBe(0);
    expect(sent).toHaveLength(2);
  });

  it("Ruhezeit: Erinnerung bleibt fällig und kommt danach", async () => {
    await subscribe("aWorker1");
    await t.owner.delete(pushQuietHours).where(eq(pushQuietHours.userId, SEED.users.aWorker1.id));
    const id = await newReport("aWorker1");
    await setReminder(t.app, ctx("aWorker1"), { reportId: id, preset: "1h" }, NOW);
    await makeDue(id, new Date("2026-12-16T20:00:00Z"));
    const { sent, push } = pushFake();
    const night = new Date("2026-12-16T21:30:00Z"); // 22:30 Berlin
    expect((await runRemindersTick({ jobs: t.jobs, push, now: () => night })).due).toBe(0);
    expect(await count()).toBe(1);
    const morning = new Date("2026-12-17T06:30:00Z"); // 7:30 Berlin
    expect((await runRemindersTick({ jobs: t.jobs, push, now: () => morning })).due).toBe(1);
    expect(sent).toHaveLength(1);
    expect(await count()).toBe(0);
  });

  it("Erinnerung an inzwischen erledigte Meldung wird ohne Push gelöscht", async () => {
    await subscribe("aWorker1");
    const id = await newReport("aWorker1");
    await setReminder(t.app, ctx("aWorker1"), { reportId: id, preset: "1h" }, NOW);
    await makeDue(id);
    // Büro erledigt; die Erinnerung der Baustelle kann es mangels Recht (RLS) nicht löschen.
    await setReportStatus(t.app, ctx("aOffice"), { reportId: id, status: "done" });
    expect(await count()).toBe(1);
    const { sent, push } = pushFake();
    const summary = await runRemindersTick({ jobs: t.jobs, push, now: () => NOW });
    expect(summary).toMatchObject({ due: 0, dropped: 1 });
    expect(sent).toEqual([]);
    expect(await count()).toBe(0);
  });
});
