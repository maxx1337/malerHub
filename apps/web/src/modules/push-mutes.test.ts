import { randomUUID } from "node:crypto";
import { announcements, pushMutes, pushSubscriptions, reports } from "@malerhub/db";
import {
  createTestDatabase,
  disableQuietHours,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import type { PushSender } from "@/server/push-delivery";
import { createMemoryStorage } from "@/server/storage/types";
import { runAnnouncementsTick } from "./announcements/jobs";
import { createAnnouncement } from "./announcements/service";
import { myPushMutes, pushTopicsFor, setPushMute } from "./push-mutes";
import { runReportsTick } from "./reports/jobs";
import { createReport, setReportStatus } from "./reports/service";

let t: TestDatabase;
const ctx = (key: SeedUserKey) => seedContext(key);

function pushFake() {
  const sent: { endpoint: string; message: PushMessage }[] = [];
  const push: PushSender = async (subs, message) => {
    for (const s of subs) sent.push({ endpoint: s.endpoint, message });
    return { sent: subs.length, expired: [] };
  };
  return { sent, push };
}

const subscribe = (key: SeedUserKey) =>
  t.owner.insert(pushSubscriptions).values({
    tenantId: SEED.tenants[SEED.users[key].tenant].id,
    userId: SEED.users[key].id,
    endpoint: `https://push.example.test/${key}`,
    p256dh: "p",
    auth: "a",
  });

const receivers = (sent: { endpoint: string }[]) => sent.map((s) => s.endpoint.split("/").pop()).sort();

beforeAll(async () => {
  t = await createTestDatabase();
  await disableQuietHours(t);
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(reports);
  await t.owner.delete(announcements);
  await t.owner.delete(pushSubscriptions);
  await t.owner.delete(pushMutes);
});

describe("Benachrichtigungen je Person", () => {
  it("bietet nur passende Themen an", () => {
    const all = ["license-check", "reports", "announcements", "training"];
    const topics = (role: "admin" | "office" | "management" | "worker", modules = all) =>
      pushTopicsFor({ role }, modules).map((o) => o.topic);
    const office = [
      "reports-new",
      "reports-stale",
      "reports-done",
      "announcements",
      "site-plan",
      "license-submitted",
      "training-instruct",
    ];
    expect(topics("office")).toEqual(office);
    expect(topics("admin")).toEqual([...office, "imports-held"]);
    expect(topics("worker")).toEqual(["reports-done", "announcements", "site-plan"]);
    expect(topics("management", [])).toEqual(["site-plan"]);
  });

  it("an- und abschalten wirkt nur für die Person selbst", async () => {
    await setPushMute(t.app, ctx("aWorker1"), "announcements", true);
    await setPushMute(t.app, ctx("aWorker1"), "announcements", true); // doppelt: kein Fehler
    expect([...(await myPushMutes(t.app, ctx("aWorker1")))]).toEqual(["announcements"]);
    expect(await myPushMutes(t.app, ctx("aWorker2"))).toEqual(new Set());
    await setPushMute(t.app, ctx("aWorker1"), "announcements", false);
    expect(await myPushMutes(t.app, ctx("aWorker1"))).toEqual(new Set());
  });

  it("Jobs senden nicht an Personen, die das Thema abgeschaltet haben", async () => {
    for (const key of ["aAdmin", "aOffice", "aWorker1", "aWorker2"] as const) await subscribe(key);
    await setPushMute(t.app, ctx("aAdmin"), "reports-new", true);
    await setPushMute(t.app, ctx("aWorker1"), "announcements", true);
    await setPushMute(t.app, ctx("aWorker2"), "reports-done", true);
    const storage = createMemoryStorage();

    // Neue Meldungen: nur Büro, nicht Admin.
    for (const key of ["aWorker1", "aWorker2"] as const) {
      await createReport(t.app, ctx(key), {
        kind: "material",
        text: `von ${key}`,
        siteId: null,
        idempotencyKey: randomUUID(),
        photo: null,
      });
    }
    let fake = pushFake();
    await runReportsTick({ jobs: t.jobs, storage, push: fake.push });
    expect(receivers(fake.sent)).toEqual(["aOffice"]);

    // Erledigt: nur aWorker1, aWorker2 hat es abgeschaltet.
    const all = await t.owner.select({ id: reports.id }).from(reports);
    for (const r of all) await setReportStatus(t.app, ctx("aOffice"), { reportId: r.id, status: "done" });
    fake = pushFake();
    const summary = await runReportsTick({ jobs: t.jobs, storage, push: fake.push });
    expect(summary.doneNotified).toBe(2); // vermerkt, auch ohne Push
    expect(receivers(fake.sent)).toEqual(["aWorker1"]);

    // Aushänge: alle außer aWorker1 und der schreibenden Person.
    await createAnnouncement(t.app, ctx("aOffice"), {
      title: "Info",
      body: "Text",
      pinned: false,
      expiresOn: null,
    });
    fake = pushFake();
    await runAnnouncementsTick({ jobs: t.jobs, storage: createMemoryStorage(), push: fake.push });
    expect(receivers(fake.sent)).toEqual(["aAdmin", "aWorker2"]);
  });
});
