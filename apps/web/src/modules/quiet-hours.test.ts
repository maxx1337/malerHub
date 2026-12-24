import { pushQuietHours, pushSubscriptions } from "@malerhub/db";
import {
  createTestDatabase,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import type { PushSender } from "@/server/push-delivery";
import { createMemoryStorage } from "@/server/storage/types";
import { NEW_ANNOUNCEMENT_MESSAGE, runAnnouncementsTick } from "./announcements/jobs";
import { createAnnouncement } from "./announcements/service";
import {
  DEFAULT_QUIET,
  formatMinute,
  isQuietAt,
  myQuietHours,
  quietHoursInput,
  saveQuietHours,
} from "./quiet-hours";
import { QUIET_RELEASE_MESSAGE, runQuietRelease } from "./quiet-release-job";

// Donnerstag, 17.12.2026 (Winterzeit, UTC+1) und Samstag, 19.12.2026.
const thu = (hhmm: string) => new Date(`2026-12-17T${hhmm}:00+01:00`);
const sat = (hhmm: string) => new Date(`2026-12-19T${hhmm}:00+01:00`);

describe("isQuietAt", () => {
  it("Standard: 20 bis 6 Uhr und am Wochenende", () => {
    expect(isQuietAt(DEFAULT_QUIET, thu("19:59"))).toBe(false);
    expect(isQuietAt(DEFAULT_QUIET, thu("20:00"))).toBe(true);
    expect(isQuietAt(DEFAULT_QUIET, thu("03:00"))).toBe(true);
    expect(isQuietAt(DEFAULT_QUIET, thu("06:00"))).toBe(false);
    expect(isQuietAt(DEFAULT_QUIET, thu("12:00"))).toBe(false);
    expect(isQuietAt(DEFAULT_QUIET, sat("12:00"))).toBe(true);
  });

  it("deutsche Zeit auch im Sommer; tagsüber-Spanne; aus; gleiche Zeiten = nur Wochenende", () => {
    const summer = new Date("2026-07-15T20:30:00+02:00");
    expect(isQuietAt(DEFAULT_QUIET, summer)).toBe(true);
    const lunch = { enabled: true, startMinute: 12 * 60, endMinute: 13 * 60, weekends: false };
    expect(isQuietAt(lunch, thu("12:30"))).toBe(true);
    expect(isQuietAt(lunch, thu("13:00"))).toBe(false);
    expect(isQuietAt(lunch, sat("10:00"))).toBe(false);
    expect(isQuietAt({ ...DEFAULT_QUIET, enabled: false }, sat("03:00"))).toBe(false);
    const weekendOnly = { enabled: true, startMinute: 0, endMinute: 0, weekends: true };
    expect(isQuietAt(weekendOnly, thu("03:00"))).toBe(false);
    expect(isQuietAt(weekendOnly, sat("12:00"))).toBe(true);
  });

  it("Eingabe: Uhrzeiten HH:MM", () => {
    expect(quietHoursInput.parse({ enabled: true, start: "21:30", end: "05:45", weekends: false })).toEqual({
      enabled: true,
      start: 21 * 60 + 30,
      end: 5 * 60 + 45,
      weekends: false,
    });
    expect(
      quietHoursInput.safeParse({ enabled: true, start: "24:00", end: "05:00", weekends: true }).success,
    ).toBe(false);
    expect(formatMinute(6 * 60 + 5)).toBe("06:05");
  });
});

describe("Ruhezeiten in Jobs", () => {
  let t: TestDatabase;
  const ctx = (key: SeedUserKey) => seedContext(key);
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
  const who = (sent: { endpoint: string }[]) => sent.map((s) => s.endpoint.split("/").pop()).sort();

  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.close();
  });

  it("eigene Einstellung: Standard ohne Zeile, speichern wirkt nur für die Person", async () => {
    expect(await myQuietHours(t.app, ctx("aWorker1"))).toEqual(DEFAULT_QUIET);
    const mine = { enabled: true, startMinute: 18 * 60, endMinute: 7 * 60, weekends: false };
    await saveQuietHours(t.app, ctx("aWorker1"), mine);
    await saveQuietHours(t.app, ctx("aWorker1"), mine); // zweimal: Update
    expect(await myQuietHours(t.app, ctx("aWorker1"))).toEqual(mine);
    expect(await myQuietHours(t.app, ctx("aWorker2"))).toEqual(DEFAULT_QUIET);
  });

  it("hält Pushes in der Ruhezeit zurück und schickt danach einen Sammel-Hinweis", async () => {
    for (const key of ["aAdmin", "aWorker1", "aWorker2"] as const) await subscribe(key);
    // aAdmin hat keine Ruhezeit; aWorker1 18–7 Uhr (oben), aWorker2 Standard 20–6 Uhr.
    await saveQuietHours(t.app, ctx("aAdmin"), { ...DEFAULT_QUIET, enabled: false });
    await createAnnouncement(t.app, ctx("aOffice"), {
      title: "Info",
      body: "Text",
      pinned: false,
      expiresOn: null,
    });

    let fake = pushFake();
    await runAnnouncementsTick({
      jobs: t.jobs,
      storage: createMemoryStorage(),
      push: fake.push,
      now: () => thu("22:00"),
    });
    expect(fake.sent).toEqual([
      { endpoint: "https://push.example.test/aAdmin", message: NEW_ANNOUNCEMENT_MESSAGE(1) },
    ]);

    // 5 Uhr: für beide noch Ruhezeit.
    fake = pushFake();
    expect((await runQuietRelease({ jobs: t.jobs, push: fake.push, now: () => thu("05:00") })).released).toBe(
      0,
    );
    // 6:30 Uhr: aWorker2 frei, aWorker1 erst ab 7 Uhr.
    fake = pushFake();
    await runQuietRelease({ jobs: t.jobs, push: fake.push, now: () => thu("06:30") });
    expect(fake.sent).toEqual([
      { endpoint: "https://push.example.test/aWorker2", message: QUIET_RELEASE_MESSAGE(1) },
    ]);
    fake = pushFake();
    await runQuietRelease({ jobs: t.jobs, push: fake.push, now: () => thu("07:15") });
    expect(who(fake.sent)).toEqual(["aWorker1"]);
    // Danach nichts mehr offen.
    fake = pushFake();
    expect((await runQuietRelease({ jobs: t.jobs, push: fake.push, now: () => thu("08:00") })).released).toBe(
      0,
    );
    const held = await t.owner.select({ heldAt: pushQuietHours.heldAt }).from(pushQuietHours);
    expect(held.every((h) => h.heldAt === null)).toBe(true);
  });
});
