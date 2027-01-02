import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import {
  auditLog,
  REPORT_KINDS as DB_REPORT_KINDS,
  employeeLinks,
  inboxReads,
  pushSubscriptions,
  reports,
  siteAssignments,
  sites,
  tenants,
} from "@malerhub/db";
import {
  createTestDatabase,
  disableQuietHours,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import { addDays, berlinToday } from "@/modules/site-plan";
import type { PushSender } from "@/server/push-delivery";
import { createMemoryStorage } from "@/server/storage/types";
import { markReportsSeen, unseenReportCounts } from "./badge";
import { DONE_RETENTION_DAYS, groupSiteOptions, REPORT_KINDS, reportInput, type SiteOption } from "./domain";
import {
  NEW_REPORTS_MESSAGE,
  REPORT_DONE_MESSAGE,
  REPORT_PROGRESS_MESSAGE,
  runReportsTick,
  STALE_REPORTS_MESSAGE,
} from "./jobs";
import {
  createReport,
  isDuplicate,
  listReports,
  myReports,
  reportPhotoKey,
  setReportStatus,
  siteOptions,
  storagePrefix,
} from "./service";

const DAY = 24 * 60 * 60 * 1000;
const A = SEED.tenants.a.id;
let t: TestDatabase;
let activeSite = "";
let inactiveSite = "";

const ctx = (key: SeedUserKey) => seedContext(key);
const create = (key: SeedUserKey, values: Partial<Parameters<typeof createReport>[2]> = {}) =>
  createReport(t.app, ctx(key), {
    kind: "material",
    text: `von ${key}`,
    siteId: null,
    idempotencyKey: randomUUID(),
    photo: null,
    ...values,
  });

async function idOf(text: string): Promise<string> {
  const [row] = await t.owner.select({ id: reports.id }).from(reports).where(eq(reports.text, text));
  if (!row) throw new Error("keine Meldung");
  return row.id;
}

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
  const site = async (externalId: string) => {
    const [row] = await t.owner
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.tenantId, A), eq(sites.externalId, externalId)));
    if (!row) throw new Error("Seed-Baustelle fehlt");
    return row.id;
  };
  activeSite = await site("seed-S1");
  inactiveSite = await site("seed-S3");
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  await t.owner.delete(reports);
  await t.owner.delete(pushSubscriptions);
  await t.owner.delete(inboxReads);
});

describe("Eingaben", () => {
  it("Arten im Browser-Code passen zur Datenbank", () => {
    expect(REPORT_KINDS).toEqual(DB_REPORT_KINDS);
  });

  it("Text Pflicht, Baustelle leer = ohne Baustelle", () => {
    expect(reportInput.safeParse({ kind: "defect", text: "  " }).success).toBe(false);
    expect(reportInput.safeParse({ kind: "x", text: "a" }).success).toBe(false);
    expect(reportInput.parse({ kind: "defect", text: " Riss ", siteId: "" })).toEqual({
      kind: "defect",
      text: "Riss",
      siteId: null,
    });
  });
});

describe("Melden", () => {
  it("ist idempotent über den Idempotency-Key", async () => {
    const idempotencyKey = randomUUID();
    expect(await create("aWorker1", { idempotencyKey })).toEqual({ created: true, withoutSite: false });
    expect(await isDuplicate(t.app, ctx("aWorker1"), idempotencyKey)).toBe(true);
    expect(await create("aWorker1", { idempotencyKey })).toEqual({ created: false, withoutSite: false });
    expect(await myReports(t.app, ctx("aWorker1"))).toHaveLength(1);
  });

  it("abgeschlossene Baustelle: Meldung geht nicht verloren, sondern kommt ohne Baustelle an", async () => {
    expect(await create("aWorker1", { siteId: inactiveSite })).toEqual({ created: true, withoutSite: true });
    expect(await create("aWorker1", { siteId: activeSite, text: "mit" })).toEqual({
      created: true,
      withoutSite: false,
    });
    const mine = await myReports(t.app, ctx("aWorker1"));
    expect(mine.map((r) => [r.text, r.site?.number ?? null])).toEqual([
      ["mit", "2026-041"],
      ["von aWorker1", null],
    ]);
  });

  it("Baustelle wählt nur aus aktiven Baustellen", async () => {
    const options = await siteOptions(t.app, ctx("aWorker1"));
    expect(options.map((o) => o.label)).toEqual([
      "2026-042 – Fassade Einfamilienhaus",
      "2026-041 – Treppenhaus streichen",
    ]);
  });
});

describe("Eingeplante Baustellen zuerst (#30)", () => {
  const now = new Date();
  const labels = (options: SiteOption[]) => options.map((o) => [o.label.slice(0, 8), o.plan?.when ?? null]);
  const assign = (externalId: string, site: string, from: number, to = from) => ({
    tenantId: A,
    externalId,
    siteExternalId: site,
    employeeExternalId: "M1",
    startDate: addDays(berlinToday(now), from),
    endDate: addDays(berlinToday(now), to),
  });
  beforeAll(async () => {
    await t.owner
      .insert(employeeLinks)
      .values({ tenantId: A, userId: SEED.users.aWorker1.id, employeeExternalId: "M1" });
    await t.owner.insert(sites).values(
      ["030", "031", "032"].map((n) => ({
        tenantId: A,
        externalId: `plan-${n}`,
        number: `2026-${n}`,
        name: "Planung",
      })),
    );
  });
  beforeEach(async () => {
    await t.owner.delete(siteAssignments);
  });
  afterAll(async () => {
    await t.owner.delete(siteAssignments);
    await t.owner.delete(employeeLinks);
    await t.owner.delete(sites).where(eq(sites.name, "Planung"));
  });

  it("heute, dann nächste Tage nach Termin, dann der Rest nach Nummer", async () => {
    await t.owner.insert(siteAssignments).values([
      assign("E1", "plan-030", -2, 1),
      // Heute und später eingeplant: steht nur einmal, unter heute.
      assign("E2", "plan-030", 3),
      assign("E3", "seed-S1", 5),
      assign("E4", "plan-031", 2),
      // Außerhalb der Woche, vorbei oder abgeschlossen: keine Hervorhebung.
      assign("E5", "plan-032", 7),
      assign("E6", "seed-S2", -3, -1),
      assign("E7", "seed-S3", 0),
    ]);
    expect(labels(await siteOptions(t.app, ctx("aWorker1"), now))).toEqual([
      ["2026-030", "today"],
      ["2026-031", "next"],
      ["2026-041", "next"],
      ["2026-042", null],
      ["2026-032", null],
    ]);
    const [first] = await siteOptions(t.app, ctx("aWorker1"), now);
    expect(first?.plan).toEqual({ when: "today", asOf: berlinToday(now) });
    // Die Einteilung anderer Personen ändert die eigene Reihenfolge nicht.
    const others = await siteOptions(t.app, ctx("aWorker2"), now);
    expect(others.every((o) => o.plan === undefined)).toBe(true);
    expect(others[0]?.label).toMatch(/^2026-042/);
  });

  it("Gruppen der Auswahl: nur mit Inhalt, ohne Einteilung eine Liste ohne Überschrift", () => {
    const day = "2026-12-16";
    const today = { id: "1", label: "A", plan: { when: "today", asOf: day } as const };
    const next = { id: "2", label: "B", plan: { when: "next", asOf: day } as const };
    const rest = { id: "3", label: "C" };
    expect(groupSiteOptions([today, next, rest], day)).toEqual([
      { label: "Heute eingeplant", sites: [today] },
      { label: "Nächste Tage eingeplant", sites: [next] },
      { label: "Weitere Baustellen", sites: [rest] },
    ]);
    expect(groupSiteOptions([next], day)).toEqual([{ label: "Nächste Tage eingeplant", sites: [next] }]);
    expect(groupSiteOptions([rest], day)).toEqual([{ label: null, sites: [rest] }]);
    expect(groupSiteOptions([], day)).toEqual([]);
    // Stand von einem früheren Tag: nicht mehr „heute“ behaupten.
    expect(groupSiteOptions([today, next, rest], "2026-12-17")).toEqual([
      { label: "Zuletzt eingeplant", sites: [today, next] },
      { label: "Weitere Baustellen", sites: [rest] },
    ]);
  });
});

describe("Ansehen und erledigen", () => {
  it("Baustelle sieht nur eigene Meldungen, die Liste aller nur Büro/Geschäftsführung/Admin", async () => {
    await create("aWorker1");
    await create("aWorker2");
    expect((await myReports(t.app, ctx("aWorker1"))).map((r) => r.text)).toEqual(["von aWorker1"]);
    await expect(listReports(t.app, ctx("aWorker1"), { status: "open" })).rejects.toThrow(ForbiddenError);
    const all = await listReports(t.app, ctx("aManagement"), { status: "open" });
    expect(all.map((r) => [r.text, r.reporterName]).sort()).toEqual([
      ["von aWorker1", "Willi Werker"],
      ["von aWorker2", "Wanda Werkerin"],
    ]);
    expect(await listReports(t.app, ctx("bOffice"), { status: "open" })).toEqual([]);
    // Ansehen fremder Meldungen wird protokolliert, nur mit Anzahl (keine Namen, keine Texte).
    const views = await t.owner
      .select({ actor: auditLog.actorUserId, details: auditLog.details })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "report"), eq(auditLog.action, "view")));
    expect(views).toEqual([{ actor: SEED.users.aManagement.id, details: { count: 2 } }]);
  });

  it("Büro erledigt und öffnet wieder (protokolliert); Geschäftsführung darf das nicht", async () => {
    await create("aWorker1");
    const [report] = await listReports(t.app, ctx("aOffice"), { status: "open" });
    if (!report) throw new Error("keine Meldung");
    await expect(
      setReportStatus(t.app, ctx("aManagement"), { reportId: report.id, status: "done" }),
    ).rejects.toThrow(ForbiddenError);

    expect(await setReportStatus(t.app, ctx("aOffice"), { reportId: report.id, status: "done" })).toEqual({
      ok: true,
      data: undefined,
    });
    // Doppelt erledigen (z. B. zwei Personen gleichzeitig) meldet einen Hinweis.
    expect((await setReportStatus(t.app, ctx("aAdmin"), { reportId: report.id, status: "done" })).ok).toBe(
      false,
    );
    const done = await listReports(t.app, ctx("aOffice"), { status: "done" });
    expect(done.map((r) => r.id)).toEqual([report.id]);
    expect(done[0]?.doneAt).toBeInstanceOf(Date);

    expect((await setReportStatus(t.app, ctx("aOffice"), { reportId: report.id, status: "open" })).ok).toBe(
      true,
    );
    expect(await listReports(t.app, ctx("aOffice"), { status: "done" })).toEqual([]);

    const audit = await t.owner
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, "report"), eq(auditLog.entityId, report.id)));
    expect(audit).toHaveLength(2);
  });

  it("Foto: eigene ohne Protokoll, Büro mit Protokoll, andere Baustelle nicht", async () => {
    const key = `${storagePrefix(A)}${randomUUID()}.jpg`;
    await create("aWorker1", { photo: { key, byteSize: 3 } });
    const [own] = await myReports(t.app, ctx("aWorker1"));
    if (!own) throw new Error("keine Meldung");
    expect(own.hasPhoto).toBe(true);

    expect(await reportPhotoKey(t.app, ctx("aWorker1"), own.id)).toBe(key);
    expect(await reportPhotoKey(t.app, ctx("aWorker2"), own.id)).toBeNull();
    expect(await reportPhotoKey(t.app, ctx("bOffice"), own.id)).toBeNull();
    const viewsBefore = await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "report_photo"));
    expect(viewsBefore).toHaveLength(0);
    expect(await reportPhotoKey(t.app, ctx("aOffice"), own.id)).toBe(key);
    const views = await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "report_photo"));
    expect(views.map((v) => v.entityId)).toEqual([own.id]);
    // Reine Berechtigungsprüfung einer Seite schreibt nichts dazu.
    expect(await reportPhotoKey(t.app, ctx("aOffice"), own.id, "photo", { audit: false })).toBe(key);
    expect(await reportPhotoKey(t.app, ctx("aWorker2"), own.id, "photo", { audit: false })).toBeNull();
    const after = await t.owner.select().from(auditLog).where(eq(auditLog.entityType, "report_photo"));
    expect(after).toHaveLength(1);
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

  it("benachrichtigt Admin und Büro genau einmal, ohne Inhalt; nicht über eigene Meldungen", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement", "aWorker1"] as const) await subscribe(key);
    await create("aWorker1");
    await create("aOffice");
    const { sent, push } = pushFake();
    const storage = createMemoryStorage();

    const [first, second] = await Promise.all([
      runReportsTick({ jobs: t.jobs, storage, push }),
      runReportsTick({ jobs: t.jobs, storage, push }),
    ]);
    expect((first?.notified ?? 0) + (second?.notified ?? 0)).toBe(2);
    expect(sent.map((s) => [s.endpoint, s.message]).sort()).toEqual([
      ["https://push.example.test/aAdmin", NEW_REPORTS_MESSAGE(2, 2)],
      ["https://push.example.test/aOffice", NEW_REPORTS_MESSAGE(1, 1)],
    ]);
    // Weder Inhalt der Meldung noch Namen in der Benachrichtigung.
    const payload = JSON.stringify(sent.map((s) => s.message));
    expect(payload).not.toMatch(/von aWorker1|von aOffice|Willi|Bea/);

    const again = await runReportsTick({ jobs: t.jobs, storage, push });
    expect(again.notified).toBe(0);
    expect(sent).toHaveLength(2);
  });

  it("informiert die meldende Person einmal je Erledigung, mit Antwort nur in der App", async () => {
    for (const key of ["aOffice", "aWorker1", "aWorker2"] as const) await subscribe(key);
    await create("aWorker1", { text: "Farbe fehlt" });
    await create("aWorker1", { text: "Rolle fehlt" });
    await create("aWorker2", { text: "bleibt offen" });
    const first = { data: { id: await idOf("Farbe fehlt") } };
    const second = { data: { id: await idOf("Rolle fehlt") } };
    const storage = createMemoryStorage();
    await runReportsTick({ jobs: t.jobs, storage, push: null }); // Büro über neue informiert (ohne Push)

    const done = (id: string, reply?: string) =>
      setReportStatus(t.app, ctx("aOffice"), { reportId: id, status: "done", reply });
    expect(await done(first.data.id, "Kommt morgen mit der Lieferung")).toEqual({
      ok: true,
      data: undefined,
    });
    await done(second.data.id);
    const { sent, push } = pushFake();
    const summary = await runReportsTick({ jobs: t.jobs, storage, push });
    expect(summary.doneNotified).toBe(2);
    expect(sent.map((s) => [s.endpoint, s.message])).toEqual([
      ["https://push.example.test/aWorker1", REPORT_DONE_MESSAGE(2, 0)],
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/Kommt morgen|Farbe/);
    // Antwort sieht die meldende Person in „Meine Meldungen“.
    const mine = await myReports(t.app, ctx("aWorker1"));
    expect(mine.find((r) => r.id === first.data.id)?.reply).toBe("Kommt morgen mit der Lieferung");
    expect(mine.find((r) => r.id === second.data.id)?.reply).toBeNull();
    // Kein zweites Mal; nach Wieder öffnen und Erledigen wieder, Antwort dabei neu.
    expect((await runReportsTick({ jobs: t.jobs, storage, push })).doneNotified).toBe(0);
    await setReportStatus(t.app, ctx("aOffice"), { reportId: first.data.id, status: "open" });
    expect((await myReports(t.app, ctx("aWorker1"))).find((r) => r.id === first.data.id)?.reply).toBeNull();
    await done(first.data.id);
    expect((await runReportsTick({ jobs: t.jobs, storage, push })).doneNotified).toBe(1);
    expect(sent.at(-1)?.message).toEqual(REPORT_DONE_MESSAGE(1, 0));
  });

  it("informiert die meldende Person einmal, wenn ihre Meldung in Arbeit ist; alte Wechsel nicht", async () => {
    for (const key of ["aOffice", "aWorker1", "aWorker2"] as const) await subscribe(key);
    await create("aWorker1", { text: "Farbe fehlt" });
    await create("aWorker2", { text: "längst in Arbeit" });
    const id = await idOf("Farbe fehlt");
    await t.owner
      .update(reports)
      .set({ status: "in_progress", updatedAt: new Date(Date.now() - 2 * DAY) })
      .where(eq(reports.text, "längst in Arbeit"));
    const storage = createMemoryStorage();
    await runReportsTick({ jobs: t.jobs, storage, push: null });
    const set = (status: "open" | "in_progress") =>
      setReportStatus(t.app, ctx("aOffice"), { reportId: id, status });
    await set("in_progress");
    const { sent, push } = pushFake();
    const tick = () => runReportsTick({ jobs: t.jobs, storage, push });
    const both = await Promise.all([tick(), tick()]);
    expect(both.reduce((n, s) => n + s.progressNotified, 0)).toBe(1);
    expect(sent.map((s) => [s.endpoint, s.message])).toEqual([
      ["https://push.example.test/aWorker1", REPORT_PROGRESS_MESSAGE(1, 0)],
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/Farbe|Willi|Bea/);
    // Zurück auf offen und wieder in Arbeit: neuer Hinweis.
    await set("open");
    await set("in_progress");
    expect((await tick()).progressNotified).toBe(1);
    expect((await tick()).progressNotified).toBe(0);
  });

  it("Wechsel während eines laufenden Durchgangs wird nur einmal gemeldet", async () => {
    await create("aWorker1", { text: "in Arbeit" });
    await create("aWorker1", { text: "erledigt" });
    const set = async (text: string, status: "in_progress" | "done") =>
      setReportStatus(t.app, ctx("aOffice"), { reportId: await idOf(text), status });
    await set("in Arbeit", "in_progress");
    await set("erledigt", "done");
    // Der Durchgang hat vor den Wechseln begonnen.
    const early = () => new Date(Date.now() - 60_000);
    const tick = (now?: () => Date) =>
      runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push: null, now });
    expect(await tick(early)).toMatchObject({ progressNotified: 1, doneNotified: 1 });
    expect(await tick()).toMatchObject({ progressNotified: 0, doneNotified: 0 });
  });

  it("erinnert Admin und Büro einmal an Meldungen, die 3 Tage offen sind", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement", "aWorker1", "bOffice"] as const)
      await subscribe(key);
    for (const text of ["alt 1", "alt 2", "in Arbeit", "frisch"]) await create("aWorker1", { text });
    const old = new Date(Date.now() - 3 * DAY - 60_000);
    await t.owner.update(reports).set({ updatedAt: old, notifiedAt: old });
    await t.owner.update(reports).set({ status: "in_progress" }).where(eq(reports.text, "in Arbeit"));
    await t.owner
      .update(reports)
      .set({ updatedAt: new Date(Date.now() - 3 * DAY + 60_000) })
      .where(eq(reports.text, "frisch"));
    const { sent, push } = pushFake();
    const tick = () => runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push });
    const both = await Promise.all([tick(), tick()]);
    expect(both.reduce((n, s) => n + s.staleNotified, 0)).toBe(2);
    expect(sent.map((s) => [s.endpoint, s.message]).sort()).toEqual([
      ["https://push.example.test/aAdmin", STALE_REPORTS_MESSAGE(2)],
      ["https://push.example.test/aOffice", STALE_REPORTS_MESSAGE(2)],
    ]);
    expect((await tick()).staleNotified).toBe(0);
  });

  it("alte Erledigungen lösen keinen Push aus (z. B. vor der Einführung)", async () => {
    await subscribe("aWorker1");
    await create("aWorker1", { text: "alt erledigt" });
    const created = { data: { id: await idOf("alt erledigt") } };
    await t.owner
      .update(reports)
      .set({ status: "done", doneAt: new Date(Date.now() - 2 * DAY), notifiedAt: new Date() })
      .where(eq(reports.id, created.data.id));
    const { sent, push } = pushFake();
    expect((await runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push })).doneNotified).toBe(
      0,
    );
    expect(sent).toEqual([]);
  });

  it("löscht erledigte Meldungen nach der Frist samt Foto, offene und frische bleiben", async () => {
    const storage = createMemoryStorage();
    const oldKey = `${storagePrefix(A)}${randomUUID()}.jpg`;
    const freshKey = `${storagePrefix(A)}${randomUUID()}.jpg`;
    await storage.put(oldKey, new Uint8Array([1]), "image/jpeg");
    await storage.put(freshKey, new Uint8Array([1]), "image/jpeg");
    await create("aWorker1", { text: "alt", photo: { key: oldKey, byteSize: 1 } });
    await create("aWorker1", { text: "frisch", photo: { key: freshKey, byteSize: 1 } });
    await create("aWorker1", { text: "offen" });
    const now = new Date();
    const done = (text: string, days: number) =>
      t.owner
        .update(reports)
        .set({ status: "done", doneAt: new Date(now.getTime() - days * DAY) })
        .where(eq(reports.text, text));
    await done("alt", DONE_RETENTION_DAYS + 1);
    await done("frisch", DONE_RETENTION_DAYS - 1);

    const summary = await runReportsTick({ jobs: t.jobs, storage, push: null, now: () => now });
    expect(summary.deleted).toBe(1);
    const left = await t.owner.select({ text: reports.text }).from(reports);
    expect(left.map((r) => r.text).sort()).toEqual(["frisch", "offen"]);
    expect([...storage.files.keys()]).toEqual([freshKey]);
  });

  it("Löschfrist gilt auch bei ausgeschaltetem Modul und gesperrtem Betrieb (ohne Push)", async () => {
    await create("aWorker1", { text: "alt" });
    await t.owner
      .update(reports)
      .set({ status: "done", doneAt: new Date(Date.now() - (DONE_RETENTION_DAYS + 1) * DAY) })
      .where(eq(reports.text, "alt"));
    await create("aWorker1", { text: "neu" });
    await subscribe("aOffice");
    const [tenant] = await t.owner.select().from(tenants).where(eq(tenants.id, A));
    await t.owner
      .update(tenants)
      .set({ status: "suspended", settings: { modules: [] } })
      .where(eq(tenants.id, A));
    try {
      const { sent, push } = pushFake();
      const summary = await runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push });
      expect(summary.deleted).toBe(1);
      expect(summary.notified).toBe(0);
      expect(sent).toEqual([]);
    } finally {
      await t.owner
        .update(tenants)
        .set({ status: tenant?.status ?? "active", settings: tenant?.settings ?? {} })
        .where(eq(tenants.id, A));
    }
  });

  it("Push-Fehler: kein Abbruch, Löschfrist läuft, kein zweiter Versuch", async () => {
    await subscribe("aOffice");
    await create("aWorker1", { text: "neu" });
    await create("aWorker1", { text: "alt" });
    await t.owner
      .update(reports)
      .set({ status: "done", doneAt: new Date(Date.now() - (DONE_RETENTION_DAYS + 1) * DAY) })
      .where(eq(reports.text, "alt"));
    let calls = 0;
    const failing: PushSender = async () => {
      calls++;
      throw new Error("Push-Dienst nicht erreichbar");
    };
    const summary = await runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push: failing });
    expect(summary).toMatchObject({ notified: 2, pushed: 0, deleted: 1 });
    await runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push: failing });
    expect(calls).toBe(1);
  });

  it("erzeugt das Vorschaubild genau einmal und löscht es mit dem Foto", async () => {
    const storage = createMemoryStorage();
    const photo = new Uint8Array(
      await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#468" } })
        .jpeg()
        .toBuffer(),
    );
    const key = `${storagePrefix(A)}${randomUUID()}.jpg`;
    await storage.put(key, photo, "image/jpeg");
    await create("aWorker1", { text: "mit Foto", photo: { key, byteSize: photo.length } });
    await create("aWorker1", { text: "ohne Foto" });

    const first = await runReportsTick({ jobs: t.jobs, storage, push: null });
    expect(first.thumbnails).toBe(1);
    const [row] = await t.owner
      .select({ thumbKey: reports.thumbKey })
      .from(reports)
      .where(eq(reports.text, "mit Foto"));
    const thumbKey = row?.thumbKey ?? "";
    expect(thumbKey).toMatch(new RegExp(`^${storagePrefix(A)}[0-9a-f-]{36}-thumb\\.jpg$`));
    const thumb = storage.files.get(thumbKey)?.data;
    expect(thumb && (await sharp(thumb).metadata()).width).toBe(480);

    // Zweiter Lauf: nichts mehr zu tun, die Vorschau gilt nicht als verwaist.
    const clock = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const second = await runReportsTick({ jobs: t.jobs, storage, push: null, now: () => clock });
    expect(second.thumbnails).toBe(0);
    expect(storage.files.has(thumbKey)).toBe(true);
    expect(await reportPhotoKey(t.app, ctx("aWorker1"), await idOf("mit Foto"), "thumb")).toBe(thumbKey);
    expect(await reportPhotoKey(t.app, ctx("aWorker1"), await idOf("mit Foto"))).toBe(key);

    // Löschfrist: Foto und Vorschaubild sind weg.
    await t.owner
      .update(reports)
      .set({ status: "done", doneAt: new Date(Date.now() - (DONE_RETENTION_DAYS + 1) * DAY) })
      .where(eq(reports.text, "mit Foto"));
    const purged = await runReportsTick({ jobs: t.jobs, storage, push: null });
    expect(purged.deleted).toBe(1);
    expect(purged.photosDeleted).toBe(1);
    expect([...storage.files.keys()]).toEqual([]);
  });

  it("Vorschaubild: bis es da ist, liefert die Vorschau-Adresse das Original; unlesbares Foto stoppt den Lauf nicht und wird nicht wiederholt", async () => {
    const storage = createMemoryStorage();
    const good = new Uint8Array(
      await sharp({ create: { width: 800, height: 600, channels: 3, background: "#468" } })
        .jpeg()
        .toBuffer(),
    );
    const badKey = `${storagePrefix(A)}${randomUUID()}.jpg`;
    const goodKey = `${storagePrefix(A)}${randomUUID()}.jpg`;
    await storage.put(badKey, new Uint8Array([1, 2, 3]), "image/jpeg");
    await storage.put(goodKey, good, "image/jpeg");
    await create("aWorker1", { text: "kaputt", photo: { key: badKey, byteSize: 3 } });
    await create("aWorker1", { text: "gut", photo: { key: goodKey, byteSize: good.length } });
    expect(await reportPhotoKey(t.app, ctx("aWorker1"), await idOf("kaputt"), "thumb")).toBe(badKey);

    const summary = await runReportsTick({ jobs: t.jobs, storage, push: null });
    expect(summary.thumbnails).toBe(1);
    const rows = await t.owner.select({ text: reports.text, thumbKey: reports.thumbKey }).from(reports);
    // Unlesbar: das Original dient als Vorschau und wird nicht jeden Lauf neu versucht.
    expect(rows.find((r) => r.text === "kaputt")?.thumbKey).toBe(badKey);
    expect(rows.find((r) => r.text === "gut")?.thumbKey).not.toBeNull();
    // Keine Reste im Speicher (nur zwei Fotos und eine Vorschau), zweiter Lauf versucht nichts mehr.
    expect(storage.files.size).toBe(3);
    expect((await runReportsTick({ jobs: t.jobs, storage, push: null })).thumbnails).toBe(0);
    expect(await reportPhotoKey(t.app, ctx("aWorker1"), await idOf("kaputt"), "thumb")).toBe(badKey);
  });

  it("löscht verwaiste Fotos erst nach einer Stunde, gesucht wird nur einmal am Tag", async () => {
    let clock = new Date("2026-12-01T10:00:00Z");
    const storage = createMemoryStorage(() => clock);
    const orphan = `${storagePrefix(A)}${randomUUID()}.jpg`;
    await storage.put(orphan, new Uint8Array([1]), "image/jpeg");
    await runReportsTick({ jobs: t.jobs, storage, push: null, now: () => clock });
    expect(storage.files.has(orphan)).toBe(true);
    clock = new Date(clock.getTime() + 61 * 60 * 1000);
    await runReportsTick({ jobs: t.jobs, storage, push: null, now: () => clock });
    expect(storage.files.has(orphan)).toBe(true);
    clock = new Date(clock.getTime() + 24 * 60 * 60 * 1000);
    await runReportsTick({ jobs: t.jobs, storage, push: null, now: () => clock });
    expect(storage.files.has(orphan)).toBe(false);
  });
});

describe("Zähler am App-Symbol", () => {
  const badgeOf = (key: SeedUserKey) =>
    t.app
      .withTenant(ctx(key), (tx) => unseenReportCounts(tx, [SEED.users[key].id]))
      .then((m) => m.get(SEED.users[key].id));

  it("zählt neue offene Meldungen anderer bis zum Ansehen der Liste, danach nur neuere", async () => {
    await create("aWorker1");
    await create("aOffice");
    expect(await badgeOf("aOffice")).toBe(1);
    expect(await badgeOf("aAdmin")).toBe(2);

    await t.app.withTenant(ctx("aOffice"), (tx) => markReportsSeen(tx, ctx("aOffice")));
    expect(await badgeOf("aOffice")).toBe(0);
    await create("aWorker2");
    expect(await badgeOf("aOffice")).toBe(1);
    // Andere Personen behalten ihren eigenen Stand.
    expect(await badgeOf("aAdmin")).toBe(3);
  });

  it("Push trägt den Zählerstand der Person, nicht nur die Zahl der neuen Meldungen", async () => {
    await t.owner.insert(pushSubscriptions).values({
      tenantId: A,
      userId: SEED.users.aAdmin.id,
      endpoint: "https://push.example.test/badge-aAdmin",
      p256dh: "p",
      auth: "a",
    });
    await create("aWorker1");
    const { sent, push } = pushFake();
    await runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push });
    await create("aWorker2");
    await runReportsTick({ jobs: t.jobs, storage: createMemoryStorage(), push });
    expect(sent.map((s) => s.message)).toEqual([NEW_REPORTS_MESSAGE(1, 1), NEW_REPORTS_MESSAGE(1, 2)]);
  });
});
