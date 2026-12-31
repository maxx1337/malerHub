import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import {
  auditLog,
  licenseCheckPhotos,
  licenseCheckSettings,
  licenseChecks,
  pushSubscriptions,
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
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import { createFakeMailer } from "@/server/mail";
import type { PushSender } from "@/server/push-delivery";
import { createMemoryStorage } from "@/server/storage/types";
import {
  addMonths,
  approveInput,
  checkState,
  DEFAULT_SETTINGS,
  expiresSoon,
  intervalLabel,
  needsNewCheck,
  retainUntil,
  today,
} from "./domain";
import { MESSAGES, OVERDUE_MESSAGE, runLicenseCheckTick, SUBMITTED_MESSAGE, storagePrefix } from "./jobs";
import {
  approveCheck,
  exportOverview,
  myCheck,
  overview,
  photoUploadTarget,
  purgeDiscardedPhotos,
  recordPhoto,
  rejectCheck,
  removeDriver,
  reviewData,
  saveDriver,
} from "./service";

const DAY = 24 * 60 * 60 * 1000;

describe("Fachlogik", () => {
  it("rechnet Prüfzeiträume in Monaten (Monatsende gekappt)", () => {
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2026-01-15", 6)).toBe("2026-07-15");
  });

  it("neue Kontrolle nach Ablauf des Zeitraums oder des Führerscheins", () => {
    expect(needsNewCheck(undefined, 6, "2026-01-01")).toBe(true);
    const last = { checkedOn: "2026-01-10", licenseExpiresOn: "2030-01-01" };
    expect(needsNewCheck(last, 6, "2026-07-09")).toBe(false);
    expect(needsNewCheck(last, 6, "2026-07-10")).toBe(true);
    expect(needsNewCheck({ ...last, licenseExpiresOn: "2026-03-01" }, 6, "2026-03-02")).toBe(true);
    expect(needsNewCheck({ ...last, licenseExpiresOn: null }, 6, "2026-03-02")).toBe(false);
  });

  it("Prüfzeitraum als Text (Einzahl/Mehrzahl)", () => {
    expect(intervalLabel(1)).toBe("Prüfung jeden Monat");
    expect(intervalLabel(6)).toBe("Prüfung alle 6 Monate");
  });

  it("Aufbewahrung: bis 31.12. des dritten Jahres nach Ende des Prüfzeitraums", () => {
    expect(retainUntil("2026-03-10", 6)).toBe("2029-12-31");
    expect(retainUntil("2026-08-10", 6)).toBe("2030-12-31");
  });

  it("Prüfdatum in der Zukunft wird abgelehnt", () => {
    const input = { checkId: randomUUID(), licenseClasses: ["B"], licenseExpiresOn: null };
    expect(approveInput.safeParse({ ...input, checkedOn: today() }).success).toBe(true);
    expect(approveInput.safeParse({ ...input, checkedOn: "2999-01-01" }).success).toBe(false);
  });

  it("Status: eingereicht nur mit beiden Seiten, überfällig nach der Eskalationsfrist", () => {
    const now = new Date("2026-03-20T10:00:00Z");
    const base = {
      status: "open" as const,
      rejectedAt: null,
      rejectionReason: null,
      sides: new Set<"front" | "back">(),
    };
    const created = (days: number) => new Date(now.getTime() - days * DAY);
    expect(checkState({ ...base, createdAt: created(1) }, DEFAULT_SETTINGS, now)).toBe("open");
    expect(checkState({ ...base, createdAt: created(11) }, DEFAULT_SETTINGS, now)).toBe("overdue");
    expect(
      checkState(
        { ...base, createdAt: created(11), sides: new Set(["front", "back"]) },
        DEFAULT_SETTINGS,
        now,
      ),
    ).toBe("submitted");
    expect(
      checkState({ ...base, createdAt: created(1), rejectionReason: "unscharf" }, DEFAULT_SETTINGS, now),
    ).toBe("rejected");
    // Nach einer Ablehnung zählen die Fristen neu.
    expect(
      checkState(
        { ...base, createdAt: created(11), rejectedAt: created(1), rejectionReason: "unscharf" },
        DEFAULT_SETTINGS,
        now,
      ),
    ).toBe("rejected");
    expect(expiresSoon("2026-04-10", 30, "2026-03-20")).toBe(true);
    expect(expiresSoon(null, 30, "2026-03-20")).toBe(false);
  });
});

let t: TestDatabase;
const storage = createMemoryStorage();
const ctx = (key: SeedUserKey) => seedContext(key);

async function upload(key: SeedUserKey, checkId: string, side: "front" | "back") {
  const idempotencyKey = randomUUID();
  const target = await photoUploadTarget(t.app, ctx(key), checkId, idempotencyKey);
  if (target !== "ok") return target;
  const storageKey = `${storagePrefix(ctx(key).tenantId)}${checkId}/${randomUUID()}.jpg`;
  await storage.put(storageKey, new Uint8Array([0xff, 0xd8, 0xff]), "image/jpeg");
  const result = await recordPhoto(t.app, ctx(key), {
    checkId,
    side,
    idempotencyKey,
    storageKey,
    byteSize: 3,
  });
  await purgeDiscardedPhotos(t.app, ctx(key), storage, result.discardedKeys);
  return result.target;
}

async function openCheckId(key: SeedUserKey): Promise<string> {
  const mine = await myCheck(t.app, ctx(key));
  return mine?.check?.id ?? "";
}

beforeAll(async () => {
  t = await createTestDatabase();
  await disableQuietHours(t);
});
afterAll(async () => {
  await t?.close();
});

describe("Ablauf (App-Schicht + RLS)", () => {
  it("Büro trägt Fahrer ein; dabei entsteht sofort eine offene Kontrolle", async () => {
    for (const key of ["aWorker1", "aWorker2"] as const) {
      expect(
        await saveDriver(t.app, ctx("aOffice"), { userId: SEED.users[key].id, requiredClasses: ["B", "BE"] }),
      ).toEqual({ ok: true, data: undefined });
    }
    // idempotent: erneutes Speichern ändert nur die Klassen
    await saveDriver(t.app, ctx("aOffice"), { userId: SEED.users.aWorker1.id, requiredClasses: ["B"] });
    const { rows } = await overview(t.app, ctx("aOffice"));
    expect(rows.map((r) => [r.displayName, r.state, r.requiredClasses])).toEqual([
      ["Wanda Werkerin", "open", ["B", "BE"]],
      ["Willi Werker", "open", ["B"]],
    ]);
  });

  it("Personen aus anderen Betrieben lassen sich nicht eintragen", async () => {
    const result = await saveDriver(t.app, ctx("aOffice"), {
      userId: SEED.users.bWorker1.id,
      requiredClasses: ["B"],
    });
    expect(result.ok).toBe(false);
  });

  it("Worker sieht nur die eigene Kontrolle und keine Übersicht", async () => {
    await expect(overview(t.app, ctx("aWorker1"))).rejects.toBeInstanceOf(ForbiddenError);
    const mine = await myCheck(t.app, ctx("aWorker1"));
    expect(mine?.requiredClasses).toEqual(["B"]);
    expect(mine?.check?.state).toBe("open");
    expect(await myCheck(t.app, ctx("aManagement"))).toBeNull();
    // Geschäftsführung: Übersicht ja, Prüfen nein
    expect((await overview(t.app, ctx("aManagement"))).rows.length).toBe(2);
    await expect(reviewData(t.app, ctx("aManagement"), mine?.check?.id ?? "")).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("PDF-Nachweis: Daten mit Name des eigenen Betriebs, Export protokolliert (nur Anzahl)", async () => {
    const { rows, tenantName } = await exportOverview(t.app, ctx("aManagement"));
    expect(tenantName).toBe(SEED.tenants.a.name);
    expect(rows).toHaveLength(2);
    const entries = await t.owner
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityType, "license_check_report"));
    expect(entries).toEqual([
      expect.objectContaining({
        actorUserId: SEED.users.aManagement.id,
        action: "export",
        details: { drivers: 2 },
      }),
    ]);
    expect((await exportOverview(t.app, ctx("bOffice"))).tenantName).toBe(SEED.tenants.b.name);
    await expect(exportOverview(t.app, ctx("aWorker1"))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("Fotos: nur für die eigene Kontrolle, Wiederholungen werden nicht doppelt gespeichert, neu aufnehmen ersetzt", async () => {
    const checkId = await openCheckId("aWorker1");
    expect(await upload("aWorker2", checkId, "front")).toBe("closed");
    expect(await upload("aWorker1", checkId, "front")).toBe("ok");
    expect(await upload("aWorker1", checkId, "front")).toBe("ok"); // neu aufgenommen
    const idempotencyKey = randomUUID();
    const storageKey = `${storagePrefix(ctx("aWorker1").tenantId)}${checkId}/${randomUUID()}.jpg`;
    const input = { checkId, side: "back" as const, idempotencyKey, storageKey, byteSize: 3 };
    await storage.put(storageKey, new Uint8Array([1]), "image/jpeg");
    expect((await recordPhoto(t.app, ctx("aWorker1"), input)).target).toBe("ok");
    expect(await photoUploadTarget(t.app, ctx("aWorker1"), checkId, idempotencyKey)).toBe("duplicate");
    // Wiederholung mit demselben Key verwirft das gespeicherte Foto nicht.
    expect(
      (await recordPhoto(t.app, ctx("aWorker1"), { ...input, storageKey: `${storageKey}x` })).target,
    ).toBe("duplicate");

    const rows = await t.owner
      .select()
      .from(licenseCheckPhotos)
      .where(eq(licenseCheckPhotos.checkId, checkId));
    expect(rows.map((r) => r.side).sort()).toEqual(["back", "front"]);
    expect(storage.files.size).toBe(2); // ersetztes Foto ist gelöscht
    expect((await myCheck(t.app, ctx("aWorker1")))?.check?.state).toBe("submitted");
  });

  it("niemand prüft die eigene Kontrolle", async () => {
    await saveDriver(t.app, ctx("aAdmin"), { userId: SEED.users.aOffice.id, requiredClasses: ["B"] });
    const own = await openCheckId("aOffice");
    expect(await reviewData(t.app, ctx("aOffice"), own)).toBeNull();
    const result = await approveCheck(t.app, ctx("aOffice"), {
      checkId: own,
      licenseClasses: ["B"],
      licenseExpiresOn: null,
      checkedOn: today(),
    });
    expect(result.ok).toBe(false);
  });

  it("Bestätigen nur mit allen nötigen Klassen (Issue #88); sonst bleibt die Kontrolle offen", async () => {
    const checkId = await openCheckId("aWorker1");
    const result = await approveCheck(t.app, ctx("aOffice"), {
      checkId,
      licenseClasses: ["BE"],
      licenseExpiresOn: "2033-05-01",
      checkedOn: today(),
    });
    expect(result).toEqual({ ok: false, message: "Zum Bestätigen fehlt die Klasse B." });
    expect((await myCheck(t.app, ctx("aWorker1")))?.check?.state).toBe("submitted");
  });

  it("Bestätigen löscht die Fotos nachweislich; es bleiben nur Prüfdatum, Prüfer, Klassen, Ablaufdatum, Ergebnis", async () => {
    const checkId = await openCheckId("aWorker1");
    const review = await reviewData(t.app, ctx("aOffice"), checkId);
    expect(review?.photos.length).toBe(2);

    const result = await approveCheck(t.app, ctx("aOffice"), {
      checkId,
      licenseClasses: ["B"],
      licenseExpiresOn: "2033-05-01",
      checkedOn: today(),
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.data.discardedKeys.length).toBe(2);
    expect(await purgeDiscardedPhotos(t.app, ctx("aOffice"), storage, result.data.discardedKeys)).toBe(2);

    // Nachweis: keine Datei, keine Fotozeile (auch nicht für den Owner sichtbar)
    expect(await storage.list(storagePrefix(SEED.tenants.a.id))).toEqual([]);
    expect(
      await t.owner.select().from(licenseCheckPhotos).where(eq(licenseCheckPhotos.checkId, checkId)),
    ).toEqual([]);
    const [check] = await t.owner.select().from(licenseChecks).where(eq(licenseChecks.id, checkId));
    expect(check).toMatchObject({
      status: "approved",
      reviewerName: "Bea Büro",
      licenseClasses: ["B"],
      licenseExpiresOn: "2033-05-01",
      checkedOn: today(),
    });
    // Protokoll: Ansehen der Fotos und Prüfung (nur IDs)
    const audit = await t.owner.select().from(auditLog).where(eq(auditLog.entityId, checkId));
    expect(audit.map((a) => `${a.action}:${a.entityType}`).sort()).toEqual([
      "update:license_check",
      "view:license_check_photos",
    ]);
    expect(JSON.stringify(audit)).not.toContain("Willi");

    const { rows } = await overview(t.app, ctx("aOffice"));
    expect(rows.find((r) => r.userId === SEED.users.aWorker1.id)?.state).toBe("approved");
  });

  it("Ablehnen verwirft die Fotos; die Person fotografiert neu", async () => {
    const checkId = await openCheckId("aWorker2");
    await upload("aWorker2", checkId, "front");
    await upload("aWorker2", checkId, "back");
    const result = await rejectCheck(t.app, ctx("aOffice"), { checkId, reason: "Foto unscharf" });
    if (!result.ok) throw new Error(result.message);
    await purgeDiscardedPhotos(t.app, ctx("aOffice"), storage, result.data.discardedKeys);
    expect(storage.files.size).toBe(0);
    const mine = await myCheck(t.app, ctx("aWorker2"));
    expect(mine?.check).toMatchObject({ state: "rejected", rejectionReason: "Foto unscharf", sides: [] });
  });

  it("Neue Fotos nur für eine Seite anfordern: die andere Seite bleibt, nur die gewählte wird neu fotografiert", async () => {
    const checkId = await openCheckId("aWorker2");
    await upload("aWorker2", checkId, "front");
    await upload("aWorker2", checkId, "back");
    const before = storage.files.size;
    const result = await rejectCheck(t.app, ctx("aOffice"), {
      checkId,
      reason: "Rückseite unscharf",
      sides: ["back"],
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.data.discardedKeys).toHaveLength(1);
    await purgeDiscardedPhotos(t.app, ctx("aOffice"), storage, result.data.discardedKeys);
    expect(storage.files.size).toBe(before - 1);
    expect((await myCheck(t.app, ctx("aWorker2")))?.check).toMatchObject({
      state: "rejected",
      rejectionReason: "Rückseite unscharf",
      sides: ["front"],
    });
    // Prüfende sehen bis zum neuen Foto nur die Vorderseite.
    expect((await reviewData(t.app, ctx("aOffice"), checkId))?.photos.map((p) => p.side)).toEqual(["front"]);
    await upload("aWorker2", checkId, "back");
    expect((await myCheck(t.app, ctx("aWorker2")))?.check?.state).toBe("submitted");
  });

  it("Fahrer austragen entfernt offene Kontrolle und Fotos, Nachweise bleiben", async () => {
    const checkId = await openCheckId("aWorker2");
    await upload("aWorker2", checkId, "front");
    const result = await removeDriver(t.app, ctx("aOffice"), SEED.users.aWorker2.id);
    if (!result.ok) throw new Error(result.message);
    await purgeDiscardedPhotos(t.app, ctx("aOffice"), storage, result.data.discardedKeys);
    expect(storage.files.size).toBe(0);
    expect(await t.owner.select().from(licenseChecks).where(eq(licenseChecks.id, checkId))).toEqual([]);
    expect(await myCheck(t.app, ctx("aWorker2"))).toBeNull();
  });
});

describe("Job (pg-boss-Handler, direkt aufgerufen)", () => {
  const pushed: { userIds: string[]; message: PushMessage }[] = [];
  const push: PushSender = async (subs, message) => {
    pushed.push({ userIds: subs.map((s) => s.endpoint.split("/").pop() ?? ""), message });
    return {
      sent: subs.length,
      expired: subs.filter((s) => s.endpoint.endsWith("gone")).map((s) => s.endpoint),
    };
  };
  const mailer = createFakeMailer();
  const jobStorage = createMemoryStorage();
  const tick = (offsetDays = 0) =>
    runLicenseCheckTick({
      jobs: t.jobs,
      storage: jobStorage,
      mailer,
      push,
      appUrl: "https://app.example.test",
      now: () => new Date(Date.now() + offsetDays * DAY),
    });
  const messagesFor = (key: SeedUserKey) =>
    pushed.filter((p) => p.userIds.includes(SEED.users[key].id)).map((p) => p.message.title);

  beforeAll(async () => {
    // Mandant B: Fahrer per Owner anlegen; Kontrolle entsteht durch den Job.
    await saveDriver(t.app, ctx("bOffice"), { userId: SEED.users.bWorker1.id, requiredClasses: ["B"] });
    await t.owner.delete(licenseChecks).where(eq(licenseChecks.userId, SEED.users.bWorker1.id));
    for (const key of ["bWorker1", "aOffice"] as const) {
      const c = ctx(key);
      await t.app.withTenant(c, (tx) =>
        tx.insert(pushSubscriptions).values({
          tenantId: c.tenantId,
          userId: c.userId,
          endpoint: `https://push.example.test/${c.userId}`,
          p256dh: "p",
          auth: "a",
        }),
      );
    }
  });

  it("legt fällige Kontrollen an und benachrichtigt genau einmal (idempotent)", async () => {
    const first = await tick();
    expect(first.created).toBe(1); // bWorker1
    expect(messagesFor("bWorker1")).toEqual([MESSAGES.task.title]);
    expect(messagesFor("aOffice")).toEqual([MESSAGES.task.title]);
    const again = await tick();
    expect(again.created).toBe(0);
    expect(again.pushed).toBe(0);
    expect(messagesFor("bWorker1").length).toBe(1);
  });

  it("parallele Läufe senden nichts doppelt", async () => {
    pushed.length = 0;
    await Promise.all([tick(3), tick(3)]);
    expect(messagesFor("bWorker1")).toEqual([MESSAGES.reminder.title]);
  });

  it("Erinnerung nach 3 und 7 Tagen, danach eine Eskalations-E-Mail ans Büro (ohne Namen)", async () => {
    pushed.length = 0;
    await tick(3);
    expect(messagesFor("bWorker1")).toEqual([]);
    await tick(7);
    expect(messagesFor("bWorker1")).toEqual([MESSAGES.reminder.title]);
    expect(mailer.sent).toEqual([]);
    // Ohne zuständige Person wird nicht eskaliert, sondern nachgeholt, sobald jemand eingetragen ist.
    const bTenant = ctx("bOffice").tenantId;
    await t.owner
      .update(licenseCheckSettings)
      .set({ responsibleUserId: null })
      .where(eq(licenseCheckSettings.tenantId, bTenant));
    await tick(10);
    expect(mailer.sent.map((m) => m.to[0])).toEqual(["aoffice@example.test"]);
    await t.owner
      .update(licenseCheckSettings)
      .set({ responsibleUserId: SEED.users.bOffice.id })
      .where(eq(licenseCheckSettings.tenantId, bTenant));
    await tick(11);
    // Zusätzlich zur Mail ein Push an die zuständige Person, ohne Namen.
    expect(
      pushed.filter((p) => p.userIds.includes(SEED.users.aOffice.id)).map((p) => p.message),
    ).toContainEqual(OVERDUE_MESSAGE(1));
    // je Betrieb eine Mail (A: aOffice-Kontrolle, B: bWorker1), keine weiteren
    expect(mailer.sent.length).toBe(2);
    expect(mailer.sent.map((m) => m.to[0]).sort()).toEqual(["aoffice@example.test", "boffice@example.test"]);
    for (const mail of mailer.sent) {
      expect(mail.text).toContain("überfällig");
      expect(mail.text).not.toMatch(/Bernd|Bea|Willi/);
    }
  });

  it("warnt einmal vor bald ablaufendem Führerschein", async () => {
    pushed.length = 0;
    mailer.sent.length = 0;
    // aWorker1 wurde oben mit Ablauf 2033 geprüft; Ablauf auf in 20 Tagen setzen.
    const soon = today(new Date(Date.now() + 20 * DAY));
    await t.owner
      .update(licenseChecks)
      .set({ licenseExpiresOn: soon })
      .where(eq(licenseChecks.userId, SEED.users.aWorker1.id));
    const c = ctx("aWorker1");
    await t.app.withTenant(c, (tx) =>
      tx.insert(pushSubscriptions).values({
        tenantId: c.tenantId,
        userId: c.userId,
        endpoint: `https://push.example.test/${c.userId}`,
        p256dh: "p",
        auth: "a",
      }),
    );
    await tick();
    await tick();
    expect(messagesFor("aWorker1")).toEqual([MESSAGES.expiry.title]);
    expect(mailer.sent.length).toBe(1);
    expect(mailer.sent[0]?.text).toContain("laufen bald ab");
  });

  it("Ablehnung: einmal „neu fotografieren“", async () => {
    pushed.length = 0;
    const [check] = await t.owner
      .select()
      .from(licenseChecks)
      .where(eq(licenseChecks.userId, SEED.users.bWorker1.id));
    await t.owner
      .update(licenseChecks)
      .set({ rejectedAt: new Date(), rejectionReason: "unscharf" })
      .where(eq(licenseChecks.id, check?.id ?? ""));
    await tick(12);
    await tick(12);
    expect(messagesFor("bWorker1")).toEqual([MESSAGES.rejected.title]);
  });

  it("Fotos eingereicht: Admin und Büro einmal je Einreichung, erst mit beiden Seiten, nicht zur eigenen", async () => {
    const boffice = ctx("bOffice");
    await t.owner.insert(pushSubscriptions).values({
      tenantId: boffice.tenantId,
      userId: boffice.userId,
      endpoint: `https://push.example.test/${boffice.userId}`,
      p256dh: "p",
      auth: "a",
    });
    const checkId = await openCheckId("bWorker1");
    pushed.length = 0;
    await upload("bWorker1", checkId, "front");
    await tick();
    expect(messagesFor("bOffice")).toEqual([]);
    await upload("bWorker1", checkId, "back");
    await Promise.all([tick(), tick()]);
    await tick();
    expect(pushed.filter((p) => p.userIds.includes(boffice.userId)).map((p) => p.message)).toEqual([
      SUBMITTED_MESSAGE(1),
    ]);
    expect(messagesFor("aOffice")).toEqual([]);

    // Nach einer Ablehnung zählt die nächste Einreichung wieder.
    pushed.length = 0;
    await rejectCheck(t.app, boffice, { checkId, reason: "unscharf" });
    for (const side of ["front", "back"] as const) await upload("bWorker1", checkId, side);
    await tick();
    await tick();
    expect(messagesFor("bOffice")).toEqual([SUBMITTED_MESSAGE(1).title]);

    // Eigene Fotos prüft immer jemand anderes: kein Hinweis an sich selbst.
    pushed.length = 0;
    const own = await openCheckId("aOffice");
    for (const side of ["front", "back"] as const) await upload("aOffice", own, side);
    await tick();
    expect(messagesFor("aOffice")).not.toContain(SUBMITTED_MESSAGE(1).title);
  });

  it("löscht verworfene Fotos und verwaiste Dateien", async () => {
    const tenantId = SEED.tenants.b.id;
    const [check] = await t.owner
      .select()
      .from(licenseChecks)
      .where(eq(licenseChecks.userId, SEED.users.bWorker1.id));
    const discardedKey = `${storagePrefix(tenantId)}${check?.id}/verworfen.jpg`;
    const orphanKey = `${storagePrefix(tenantId)}${check?.id}/verwaist.jpg`;
    const freshOrphan = `${storagePrefix(tenantId)}${check?.id}/gerade-hochgeladen.jpg`;
    for (const key of [discardedKey, orphanKey]) await jobStorage.put(key, new Uint8Array([1]), "image/jpeg");
    await t.owner.insert(licenseCheckPhotos).values({
      tenantId,
      checkId: check?.id ?? "",
      userId: SEED.users.bWorker1.id,
      side: "front",
      storageKey: discardedKey,
      byteSize: 1,
      idempotencyKey: randomUUID(),
      discardedAt: new Date(),
    });
    const summary = await runLicenseCheckTick({
      jobs: t.jobs,
      storage: jobStorage,
      mailer,
      push: null,
      appUrl: "https://app.example.test",
      now: () => new Date(Date.now() + 2 * 60 * 60 * 1000),
    });
    await jobStorage.put(freshOrphan, new Uint8Array([1]), "image/jpeg");
    await tick();
    expect(summary.photosDeleted).toBe(2);
    expect([...jobStorage.files.keys()]).toEqual([freshOrphan]);
    expect(
      await t.owner.select().from(licenseCheckPhotos).where(eq(licenseCheckPhotos.storageKey, discardedKey)),
    ).toEqual([]);
  });

  it("löscht alte Nachweise nach Ablauf der Aufbewahrung, die letzte Kontrolle bleibt", async () => {
    const userId = SEED.users.aWorker1.id;
    const tenantId = SEED.tenants.a.id;
    const approved = (checkedOn: string) => ({
      tenantId,
      userId,
      status: "approved" as const,
      checkedOn,
      reviewerName: "Prüfer",
      licenseClasses: ["B"],
    });
    const [old, recent] = await t.owner
      .insert(licenseChecks)
      .values([approved("2019-01-10"), approved("2025-01-10")])
      .returning({ id: licenseChecks.id });
    const latestBefore = await t.owner
      .select({ id: licenseChecks.id })
      .from(licenseChecks)
      .where(eq(licenseChecks.userId, userId));

    const summary = await tick();
    expect(summary.resultsDeleted).toBe(1);
    const left = new Set(
      (
        await t.owner
          .select({ id: licenseChecks.id })
          .from(licenseChecks)
          .where(eq(licenseChecks.userId, userId))
      ).map((r) => r.id),
    );
    expect(left.has(old?.id ?? "")).toBe(false);
    expect(left.has(recent?.id ?? "")).toBe(true);
    expect(left.size).toBe(latestBefore.length - 1);
    expect((await tick()).resultsDeleted).toBe(0);
  });
});
