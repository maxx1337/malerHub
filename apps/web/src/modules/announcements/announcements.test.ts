import { ForbiddenError } from "@malerhub/auth";
import { announcements, inboxReads, pushSubscriptions, reports } from "@malerhub/db";
import {
  createTestDatabase,
  disableQuietHours,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import type { PushSender } from "@/server/push-delivery";
import { createMemoryStorage } from "@/server/storage/types";
import { badgeCounts } from "../badge-counts";
import { markAnnouncementsSeen, unseenAnnouncementCounts } from "./badge";
import { berlinDay, isCurrent } from "./domain";
import { CHANGED_ANNOUNCEMENT_MESSAGE, NEW_ANNOUNCEMENT_MESSAGE, runAnnouncementsTick } from "./jobs";
import {
  createAnnouncement,
  deleteAnnouncement,
  getAnnouncement,
  listAnnouncements,
  updateAnnouncement,
} from "./service";

const A = SEED.tenants.a.id;
const KEEP = { revision: 0, photo: { action: "keep" } } as const;
let t: TestDatabase;
const ctx = (key: SeedUserKey) => seedContext(key);
const input = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  body: "Text",
  pinned: false,
  expiresOn: null,
  ...extra,
});
const post = async (key: SeedUserKey, title: string, extra: Record<string, unknown> = {}) => {
  const result = await createAnnouncement(t.app, ctx(key), input(title, extra));
  if (!result.ok) throw new Error(result.message);
  return result.data.id;
};
const titles = async (key: SeedUserKey) => (await listAnnouncements(t.app, ctx(key))).map((a) => a.title);
const unseen = (key: SeedUserKey) =>
  t.app
    .withTenant(ctx(key), (tx) => unseenAnnouncementCounts(tx, [SEED.users[key].id]))
    .then((m) => m.get(SEED.users[key].id));

function pushFake() {
  const sent: { endpoint: string; message: PushMessage }[] = [];
  const push: PushSender = async (subs, message) => {
    for (const s of subs) sent.push({ endpoint: s.endpoint, message });
    return { sent: subs.length, expired: [] };
  };
  return { sent, push };
}

beforeAll(async () => {
  t = await createTestDatabase();
  await disableQuietHours(t);
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(announcements);
  await t.owner.delete(inboxReads);
  await t.owner.delete(reports);
  await t.owner.delete(pushSubscriptions);
});

describe("Fachlogik", () => {
  it("gilt bis einschließlich Ablaufdatum, Datum in Deutschland", () => {
    expect(isCurrent(null, "2026-12-17")).toBe(true);
    expect(isCurrent("2026-12-17", "2026-12-17")).toBe(true);
    expect(isCurrent("2026-12-16", "2026-12-17")).toBe(false);
    // 23:30 UTC ist in Berlin schon der nächste Tag.
    expect(berlinDay(new Date("2026-12-17T23:30:00Z"))).toBe("2026-12-18");
  });
});

describe("Aushänge (App-Schicht + RLS)", () => {
  it("Büro und Admin schreiben, alle lesen; angeheftet zuerst", async () => {
    await post("aOffice", "Erster");
    await post("aAdmin", "Urlaub", { pinned: true });
    await expect(createAnnouncement(t.app, ctx("aWorker1"), input("x"))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(createAnnouncement(t.app, ctx("aManagement"), input("x"))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    for (const key of ["aWorker1", "aManagement", "aOffice"] as const) {
      expect(await titles(key)).toEqual(["Urlaub", "Erster"]);
    }
    expect(await titles("bWorker1")).toEqual([]);
  });

  it("prüft Eingaben: Pflichtfelder, Länge, kein Ablauf in der Vergangenheit", async () => {
    const empty = await createAnnouncement(t.app, ctx("aOffice"), input("  "));
    expect(empty).toMatchObject({ ok: false, message: "Bitte eine Überschrift eingeben." });
    const past = await createAnnouncement(t.app, ctx("aOffice"), input("x", { expiresOn: "2020-01-01" }));
    expect(past.ok).toBe(false);
    const long = await createAnnouncement(t.app, ctx("aOffice"), input("x".repeat(121)));
    expect(long.ok).toBe(false);
    // Browser senden Zeilenumbrüche als \r\n, das Feld zählt sie einfach.
    const body = `${"x".repeat(3990)}${"\r\n".repeat(9)}y`;
    expect((await createAnnouncement(t.app, ctx("aOffice"), input("x", { body }))).ok).toBe(true);
    expect(
      await createAnnouncement(t.app, ctx("aOffice"), input("x", { body: "x".repeat(4001) })),
    ).toMatchObject({
      ok: false,
      message: "Der Text ist zu lang (höchstens 4000 Zeichen).",
    });
  });

  it("neu nur für die anderen; Ansehen setzt zurück; abgelaufene zählen nicht", async () => {
    await post("aOffice", "Eins");
    await post("aOffice", "Zwei");
    expect(await unseen("aOffice")).toBe(0);
    expect(await unseen("aWorker1")).toBe(2);
    expect((await listAnnouncements(t.app, ctx("aWorker1"))).map((a) => a.isNew)).toEqual([true, true]);
    await t.app.withTenant(ctx("aWorker1"), (tx) => markAnnouncementsSeen(tx, ctx("aWorker1")));
    expect(await unseen("aWorker1")).toBe(0);
    expect((await listAnnouncements(t.app, ctx("aWorker1"))).map((a) => a.isNew)).toEqual([false, false]);
    // Abgelaufen (direkt eingetragen, die App lässt das nicht zu): weder sichtbar noch neu.
    await t.owner
      .insert(announcements)
      .values({ tenantId: A, title: "Alt", body: "b", expiresOn: "2020-01-01" });
    expect(await unseen("aWorker2")).toBe(2);
    expect(await titles("aWorker2")).toEqual(["Zwei", "Eins"]);
  });

  it("ändern und löschen: nur Admin/Büro, nur im eigenen Betrieb", async () => {
    const id = await post("aOffice", "Alt");
    expect(await updateAnnouncement(t.app, ctx("aAdmin"), id, input("Neu", { pinned: true }), KEEP)).toEqual({
      ok: true,
      data: { stored: true, removedFiles: [] },
    });
    expect(await getAnnouncement(t.app, ctx("aOffice"), id)).toMatchObject({ title: "Neu", pinned: true });
    await expect(getAnnouncement(t.app, ctx("aWorker1"), id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await updateAnnouncement(t.app, ctx("bOffice"), id, input("B"), KEEP)).ok).toBe(false);
    expect((await deleteAnnouncement(t.app, ctx("bOffice"), id)).ok).toBe(false);
    expect((await deleteAnnouncement(t.app, ctx("aOffice"), id)).ok).toBe(true);
    expect(await titles("aWorker1")).toEqual([]);
  });
});

describe("Zähler am App-Symbol", () => {
  it("Meldungen nur für Büro/Admin, Aushänge für alle, nur eingeschaltete Module", async () => {
    await post("aOffice", "Info");
    await t.owner.insert(reports).values({
      tenantId: A,
      createdBy: SEED.users.aWorker1.id,
      kind: "material",
      text: "Farbe",
      idempotencyKey: crypto.randomUUID(),
    });
    const people = (["aAdmin", "aOffice", "aWorker1"] as const).map((k) => ({
      id: SEED.users[k].id,
      role: SEED.users[k].role,
    }));
    const counts = (modules: string[]) =>
      t.jobs.withTenant(A, (tx) => badgeCounts(tx, people, modules)).then((m) => [...m.values()]);
    // Admin: Meldung + Aushang; Büro: Meldung (Aushang selbst geschrieben); Baustelle: Aushang.
    expect(await counts(["reports", "announcements"])).toEqual([2, 1, 1]);
    expect(await counts(["reports"])).toEqual([1, 1, 0]);
    expect(await counts([])).toEqual([0, 0, 0]);
  });
});

describe("Job", () => {
  const subscribe = (key: SeedUserKey) =>
    t.owner.insert(pushSubscriptions).values({
      tenantId: SEED.tenants[SEED.users[key].tenant].id,
      userId: SEED.users[key].id,
      endpoint: `https://push.example.test/${key}`,
      p256dh: "p",
      auth: "a",
    });

  it("benachrichtigt alle außer der schreibenden Person genau einmal, ohne Inhalt", async () => {
    for (const key of ["aAdmin", "aOffice", "aWorker1", "bWorker1"] as const) await subscribe(key);
    await post("aOffice", "Betriebsurlaub Willi");
    const { sent, push } = pushFake();
    const [first, second] = await Promise.all([
      runAnnouncementsTick({ jobs: t.jobs, storage: createMemoryStorage(), push }),
      runAnnouncementsTick({ jobs: t.jobs, storage: createMemoryStorage(), push }),
    ]);
    expect((first?.notified ?? 0) + (second?.notified ?? 0)).toBe(1);
    expect(sent.map((s) => [s.endpoint, s.message]).sort()).toEqual([
      ["https://push.example.test/aAdmin", NEW_ANNOUNCEMENT_MESSAGE(1)],
      ["https://push.example.test/aWorker1", NEW_ANNOUNCEMENT_MESSAGE(1)],
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/Betriebsurlaub|Willi/);
    expect(
      (await runAnnouncementsTick({ jobs: t.jobs, storage: createMemoryStorage(), push })).notified,
    ).toBe(0);
    expect(sent).toHaveLength(2);
  });

  it("Änderung: Push und „neu“ nur mit „erneut benachrichtigen“, einmal, nicht an die ändernde Person", async () => {
    for (const key of ["aAdmin", "aOffice", "aWorker1", "bWorker1"] as const) await subscribe(key);
    const id = await post("aOffice", "Betriebsurlaub Willi");
    const { sent, push } = pushFake();
    const tick = () => runAnnouncementsTick({ jobs: t.jobs, storage: createMemoryStorage(), push });
    await tick();
    for (const key of ["aAdmin", "aOffice", "aWorker1"] as const)
      await t.app.withTenant(ctx(key), (tx) => markAnnouncementsSeen(tx, ctx(key)));
    sent.length = 0;

    const change = (revision: number, reannounce?: boolean) =>
      updateAnnouncement(t.app, ctx("aAdmin"), id, input("Betriebsurlaub Willi 2"), {
        ...KEEP,
        revision,
        reannounce,
      });
    expect((await change(0)).ok).toBe(true);
    expect((await tick()).notified).toBe(0);
    expect(await unseen("aWorker1")).toBe(0);

    expect((await change(1, true)).ok).toBe(true);
    expect(await unseen("aWorker1")).toBe(1);
    expect(await unseen("aAdmin")).toBe(0);
    expect((await listAnnouncements(t.app, ctx("aWorker1")))[0]?.isNew).toBe(true);
    await Promise.all([tick(), tick()]);
    await tick();
    expect(sent.map((s) => [s.endpoint, s.message]).sort()).toEqual([
      ["https://push.example.test/aOffice", CHANGED_ANNOUNCEMENT_MESSAGE(1)],
      ["https://push.example.test/aWorker1", CHANGED_ANNOUNCEMENT_MESSAGE(1)],
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/Betriebsurlaub|Willi/);
  });

  it("löscht abgelaufene Aushänge, gültige bleiben", async () => {
    await post("aOffice", "Gültig", { expiresOn: berlinDay() });
    await t.owner
      .insert(announcements)
      .values({ tenantId: A, title: "Alt", body: "b", expiresOn: "2020-01-01" });
    const summary = await runAnnouncementsTick({ jobs: t.jobs, storage: createMemoryStorage(), push: null });
    expect(summary.deleted).toBe(1);
    const left = await t.owner.select({ title: announcements.title }).from(announcements);
    expect(left).toEqual([{ title: "Gültig" }]);
    expect(await t.owner.select().from(announcements).where(eq(announcements.title, "Alt"))).toEqual([]);
  });
});
