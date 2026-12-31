import { randomUUID } from "node:crypto";
import { ForbiddenError } from "@malerhub/auth";
import {
  auditLog,
  pushSubscriptions,
  trainingAssignments,
  trainingPackages,
  trainingQuestions,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  trainingVersions,
  users,
} from "@malerhub/db";
import {
  createTestDatabase,
  disableQuietHours,
  SEED,
  type SeedUserKey,
  seedContext,
  type TestDatabase,
} from "@malerhub/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PushMessage } from "@/lib/push/subscription";
import { myDataExport } from "@/server/data-export";
import type { PushSender } from "@/server/push-delivery";
import { createMemoryStorage } from "@/server/storage/types";
import * as content from "./content";
import { addDays, type SignatureInput, today } from "./domain";
import { MESSAGES, OFFICE_MESSAGE, runTrainingTick } from "./jobs";
import { packagePrefix } from "./packages";
import * as service from "./service";
import { trainingToday } from "./today";

let t: TestDatabase;
const A = SEED.tenants.a.id;
const ctx = (key: SeedUserKey) => seedContext(key);
const id = (key: SeedUserKey) => SEED.users[key].id;
const day = today();
const DRAWN: SignatureInput = { kind: "drawn", png: "iVBORw0KGgoAAAAA" };
const QUESTION = { text: "Darf eine Leiter wackeln?", options: ["ja", "nein"], correct: [1], hint: "Nie." };
const rules = {
  title: "Leitern",
  intervalMonths: 12,
  hazardous: false,
  talkRequired: true,
  paperRequired: false,
  videoUrl: null,
};

function must<T>(result: { ok: true; data: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new Error(result.message);
  return result.data;
}

async function publishedTopic(extra: Partial<typeof rules> = {}) {
  const office = ctx("aOffice");
  const { id: topicId } = must(await content.createTopic(t.app, office, { ...rules, ...extra }));
  const { revision } = must(
    await content.saveDraft(t.app, office, topicId, 0, {
      kind: "quiz",
      body: "Leiter vor jeder Benutzung prüfen.",
      questions: [QUESTION],
    }),
  );
  must(await content.publishDraft(t.app, office, topicId, revision));
  const view = await content.getTopic(t.app, office, topicId);
  return { topicId, versionId: view?.published?.id ?? "" };
}

const assign = (topicId: string, keys: SeedUserKey[], dueOn = day, intervalMonths: number | null = null) =>
  service.assign(t.app, ctx("aOffice"), { topicId, userIds: keys.map(id), dueOn, intervalMonths });
const pass = (key: SeedUserKey, x: { topicId: string; versionId: string }) =>
  service.submitQuiz(t.app, ctx(key), { ...x, answers: [[1]] });
const talk = (topicId: string, keys: SeedUserKey[], heldOn = day, by: SeedUserKey = "aOffice") =>
  service.confirmTalk(t.app, ctx(by), { topicId, userIds: keys.map(id), heldOn });
const sign = (key: SeedUserKey, topicId: string, s: SignatureInput = DRAWN) =>
  service.signRecord(t.app, ctx(key), topicId, s);
const mine = async (key: SeedUserKey) => (await service.myTrainings(t.app, ctx(key))).rows;

beforeAll(async () => {
  t = await createTestDatabase();
  await disableQuietHours(t);
});
afterAll(async () => {
  await t?.close();
});
beforeEach(async () => {
  for (const table of [
    trainingQuestions,
    trainingRecords,
    trainingTalks,
    trainingAssignments,
    trainingVersions,
    trainingPackages,
    trainingTopics,
    pushSubscriptions,
  ]) {
    await t.owner.delete(table);
  }
});

describe("Themen und Entwürfe", () => {
  it("nur Personen mit Recht legen Themen an", async () => {
    await expect(content.createTopic(t.app, ctx("aWorker1"), rules)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(content.listTopics(t.app, ctx("aManagement"))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("veröffentlicht erst, wenn nichts fehlt, und nur den zuletzt gesehenen Stand", async () => {
    const office = ctx("aOffice");
    const { id: topicId } = must(await content.createTopic(t.app, office, rules));
    expect(await content.publishDraft(t.app, office, topicId, 0)).toEqual({
      ok: false,
      message: "Es fehlt noch: Lerntext, mindestens eine Quizfrage.",
    });
    const draft = { kind: "quiz" as const, body: "Text", questions: [QUESTION] };
    must(await content.saveDraft(t.app, office, topicId, 0, draft));
    // Zweites Fenster mit altem Stand überschreibt nichts.
    expect((await content.saveDraft(t.app, ctx("aAdmin"), topicId, 0, { ...draft, body: "Alt" })).ok).toBe(
      false,
    );
    expect((await content.publishDraft(t.app, office, topicId, 0)).ok).toBe(false);
    must(await content.publishDraft(t.app, office, topicId, 1));
    expect((await content.getTopic(t.app, office, topicId))?.published?.body).toBe("Text");
  });

  it("neuer Entwurf übernimmt den Inhalt; Lernende sehen ihn erst nach dem Veröffentlichen", async () => {
    const office = ctx("aOffice");
    const { topicId, versionId } = await publishedTopic();
    must(await assign(topicId, ["aWorker1"]));
    must(await content.startDraft(t.app, office, topicId));
    must(await content.startDraft(t.app, office, topicId));
    must(
      await content.saveDraft(t.app, office, topicId, 0, {
        kind: "quiz",
        body: "Neu",
        questions: [QUESTION],
      }),
    );
    expect((await service.myTraining(t.app, ctx("aWorker1"), topicId))?.version.id).toBe(versionId);
    must(await content.publishDraft(t.app, office, topicId, 1));
    expect((await service.myTraining(t.app, ctx("aWorker1"), topicId))?.version.body).toBe("Neu");
    // Antworten zum alten Inhalt zählen nicht mehr.
    expect(await pass("aWorker1", { topicId, versionId })).toMatchObject({ ok: false });
  });

  it("Standardthemen: als Entwurf anlegen, Vorhandenes nie doppelt, danach veröffentlichbar", async () => {
    const office = ctx("aOffice");
    must(await content.createTopic(t.app, office, { ...rules, title: "leitern und  Tritte" }));
    const all = (await content.listTemplates(t.app, office)).map((x) => x.id);
    // Auch bei zwei gleichzeitigen Aufrufen, unbekannte Kennungen zählen nicht.
    const counts = await Promise.all([
      content.createFromTemplates(t.app, office, [...all, "gibt-es-nicht"]),
      content.createFromTemplates(t.app, office, all),
    ]);
    expect(counts.map((c) => must(c).count).sort((a, b) => a - b)).toEqual([0, all.length - 1]);
    expect((await content.listTemplates(t.app, office)).every((x) => x.exists)).toBe(true);
    const topics = await content.listTopics(t.app, office);
    expect(topics).toHaveLength(all.length);
    expect(topics.every((x) => x.publishedAt === null && x.people === 0)).toBe(true);
    const asbestos = topics.find((x) => x.title.startsWith("Asbest"));
    expect(asbestos?.hazardous).toBe(true);
    must(await content.publishDraft(t.app, office, asbestos?.id ?? "", 0));
    // Der andere Betrieb hat davon nichts.
    expect((await content.listTemplates(t.app, ctx("bAdmin"))).some((x) => x.exists)).toBe(false);
  });

  it("löschen nur ohne Nachweise, sonst archivieren", async () => {
    const office = ctx("aOffice");
    const x = await publishedTopic({ talkRequired: false });
    must(await assign(x.topicId, ["aWorker1"]));
    must(await pass("aWorker1", x));
    expect((await content.deleteTopic(t.app, office, x.topicId)).ok).toBe(false);
    must(await content.setTopicArchived(t.app, office, x.topicId, true));
    expect(await mine("aWorker1")).toEqual([]);
    const empty = await publishedTopic();
    must(await content.deleteTopic(t.app, office, empty.topicId));
  });
});

describe("Lernpakete", () => {
  const upload = async (topicId: string) => {
    const { packageId } = must(await content.beginPackage(t.app, ctx("aOffice"), topicId, 1000));
    return packageId;
  };
  const attach = (topicId: string, packageId: string) =>
    content.attachPackage(t.app, ctx("aOffice"), {
      topicId,
      packageId,
      title: "Leitern",
      launch: "start.html",
      fileCount: 3,
    });
  const statusOf = async (packageId: string) =>
    (await t.owner.select().from(trainingPackages).where(eq(trainingPackages.id, packageId)))[0]?.status;

  it("hochladen, ersetzen, veröffentlichen, abschließen", async () => {
    const office = ctx("aOffice");
    const { id: topicId } = must(await content.createTopic(t.app, office, { ...rules, talkRequired: false }));
    const first = await upload(topicId);
    expect(await content.pendingPackageSize(t.app, office, first)).toBe(1000);
    expect(await content.pendingPackageSize(t.app, ctx("bAdmin"), first)).toBeNull();
    must(await attach(topicId, first));
    expect((await attach(topicId, first)).ok).toBe(false);
    const second = await upload(topicId);
    // Neues Paket zählt als Änderung: Wer noch das alte vor sich hat, veröffentlicht nicht das neue.
    expect(must(await attach(topicId, second))).toEqual({ revision: 2 });
    expect((await content.publishDraft(t.app, office, topicId, 1)).ok).toBe(false);
    expect([await statusOf(first), await statusOf(second)]).toEqual(["deleting", "ready"]);

    must(
      await content.saveDraft(t.app, office, topicId, 2, { kind: "scorm", body: "Leitern", questions: [] }),
    );
    must(await content.publishDraft(t.app, office, topicId, 3));
    must(await assign(topicId, ["aWorker1"]));
    const learning = await service.myTraining(t.app, ctx("aWorker1"), topicId);
    expect(learning?.version.package).toEqual({ id: second, launchPath: "start.html" });
    const versionId = learning?.version.id ?? "";
    // Ein Quiz-Ergebnis zählt beim Paket nicht, und Fremde können nichts abschließen.
    expect((await service.submitQuiz(t.app, ctx("aWorker1"), { topicId, versionId, answers: [] })).ok).toBe(
      false,
    );
    expect((await service.completePackage(t.app, ctx("aWorker2"), { topicId, versionId })).ok).toBe(false);
    must(await service.completePackage(t.app, ctx("aWorker1"), { topicId, versionId }));
    expect((await mine("aWorker1"))[0]?.state).toBe("sign");
  });

  it("zu groß oder unbrauchbar", async () => {
    const office = ctx("aOffice");
    const { id: topicId } = must(await content.createTopic(t.app, office, rules));
    expect((await content.beginPackage(t.app, office, topicId, 151 * 1024 * 1024)).ok).toBe(false);
    const packageId = await upload(topicId);
    await content.rejectPackage(t.app, office, packageId);
    expect(await statusOf(packageId)).toBe("deleting");
  });
});

describe("Lernen, Gespräch, Unterschrift", () => {
  it("ganzer Ablauf mit Gespräch; gespeichert wird nur, dass bestanden wurde", async () => {
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1"]));
    const learning = await service.myTraining(t.app, ctx("aWorker1"), x.topicId);
    expect(JSON.stringify(learning)).not.toContain("correct");
    expect(JSON.stringify(learning)).not.toContain(QUESTION.hint);

    // Falsch: Erklärung kommt zurück, gespeichert wird nichts.
    expect(must(await service.submitQuiz(t.app, ctx("aWorker1"), { ...x, answers: [[0]] }))).toEqual({
      mistakes: [{ index: 0, hint: "Nie." }],
    });
    expect(await t.owner.select().from(trainingRecords)).toEqual([]);

    // Zweimal gesendet ergibt einen Nachweis.
    must(await pass("aWorker1", x));
    must(await pass("aWorker1", x));
    expect((await t.owner.select().from(trainingRecords)).length).toBe(1);
    expect((await mine("aWorker1"))[0]?.state).toBe("talk");
    expect((await sign("aWorker1", x.topicId)).ok).toBe(false);

    expect(must(await talk(x.topicId, ["aWorker1", "aWorker2"]))).toEqual({ count: 1 });
    expect((await mine("aWorker1"))[0]?.state).toBe("sign");
    must(await sign("aWorker1", x.topicId));
    expect((await mine("aWorker1"))[0]).toMatchObject({ state: "done", overdue: false });

    const { records } = await service.myTrainings(t.app, ctx("aWorker1"));
    const proof = await service.exportRecord(t.app, ctx("aWorker1"), records[0]?.id ?? "");
    expect(proof).toMatchObject({
      title: "Leitern",
      signatureKind: "drawn",
      talkOn: day,
      instructorName: SEED.users.aOffice.displayName,
    });
    // Büro darf, Kollege und anderer Betrieb nicht.
    const recordId = records[0]?.id ?? "";
    expect(await service.exportRecord(t.app, ctx("aOffice"), recordId)).not.toBeNull();
    expect(await service.exportRecord(t.app, ctx("aWorker2"), recordId)).toBeNull();
    expect(await service.exportRecord(t.app, ctx("bAdmin"), recordId)).toBeNull();
  });

  it("Gespräch: nie das eigene, nicht in der Zukunft, zurücknehmen bis zur Unterschrift", async () => {
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1", "aOffice"]));
    expect((await talk(x.topicId, ["aOffice"])).ok).toBe(false);
    expect((await talk(x.topicId, ["aWorker1"], addDays(day, 1))).ok).toBe(false);
    must(await talk(x.topicId, ["aWorker1"]));
    const candidates = await service.talkCandidates(t.app, ctx("aOffice"));
    expect(candidates.map((r) => r.userId)).toEqual([id("aWorker1")]);
    const talkId = candidates[0]?.talk?.id ?? "";
    expect((await service.withdrawTalk(t.app, ctx("aAdmin"), talkId)).ok).toBe(false);
    must(await service.withdrawTalk(t.app, ctx("aOffice"), talkId));
    must(await talk(x.topicId, ["aWorker1"]));
    must(await pass("aWorker1", x));
    must(await sign("aWorker1", x.topicId, { kind: "confirmed" }));
    const [used] = await t.owner.select().from(trainingTalks);
    expect((await service.withdrawTalk(t.app, ctx("aOffice"), used?.id ?? "")).ok).toBe(false);
  });

  it("stornieren öffnet die Unterweisung wieder, der Nachweis bleibt gekennzeichnet", async () => {
    const x = await publishedTopic({ talkRequired: false, paperRequired: true });
    must(await assign(x.topicId, ["aWorker1"]));
    must(await pass("aWorker1", x));
    must(await sign("aWorker1", x.topicId));
    const last = (await service.overview(t.app, ctx("aManagement")))[0]?.last;
    expect(last?.paperMissing).toBe(true);
    must(await service.filePaper(t.app, ctx("aOffice"), last?.id ?? ""));
    expect((await service.overview(t.app, ctx("aOffice")))[0]?.last?.paperMissing).toBe(false);
    must(await service.cancelRecord(t.app, ctx("aOffice"), last?.id ?? ""));
    expect((await service.cancelRecord(t.app, ctx("aOffice"), last?.id ?? "")).ok).toBe(false);
    const own = await service.myTrainings(t.app, ctx("aWorker1"));
    expect(own.rows[0]?.state).toBe("learn");
    expect(own.records[0]?.cancelled).toBe(true);
  });

  it("neuer Termin öffnet eine gültige Unterweisung wieder", async () => {
    const x = await publishedTopic({ talkRequired: false });
    must(await assign(x.topicId, ["aWorker1"]));
    must(await pass("aWorker1", x));
    must(await sign("aWorker1", x.topicId));
    expect((await mine("aWorker1"))[0]?.state).toBe("done");
    must(await assign(x.topicId, ["aWorker1"], addDays(day, 3), 6));
    expect((await mine("aWorker1"))[0]).toMatchObject({
      state: "learn",
      dueOn: addDays(day, 3),
      intervalMonths: 6,
    });
  });

  it("erneutes Zuweisen ohne Angabe lässt den eigenen Abstand stehen (unter 18)", async () => {
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1"], day, 6));
    must(await assign(x.topicId, ["aWorker1", "aWorker2"], addDays(day, 3)));
    expect((await mine("aWorker1"))[0]).toMatchObject({ intervalMonths: 6, dueOn: addDays(day, 3) });
    expect((await mine("aWorker2"))[0]?.intervalMonths).toBe(12);
  });

  it("wer auf das Gespräch wartet, bleibt sichtbar, auch wenn das Thema keines mehr verlangt", async () => {
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1", "aWorker2"]));
    must(await pass("aWorker1", x));
    must(await content.updateTopic(t.app, ctx("aOffice"), x.topicId, { ...rules, talkRequired: false }));
    const waiting = await service.talkCandidates(t.app, ctx("aOffice"));
    expect(waiting.map((r) => r.userId)).toEqual([id("aWorker1")]);
    expect(await service.openForInstructor(t.app, ctx("aOffice"))).toEqual({ talks: 1, inquiries: 0 });
    expect(await service.openForInstructor(t.app, ctx("aWorker1"))).toEqual({ talks: 0, inquiries: 0 });
    must(await talk(x.topicId, ["aWorker1"]));
    must(await sign("aWorker1", x.topicId));
  });

  it("Gespräch zählt nur nach der letzten Unterschrift, sonst Meldung statt Bestätigung", async () => {
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1"]));
    must(await talk(x.topicId, ["aWorker1"]));
    must(await pass("aWorker1", x));
    must(await sign("aWorker1", x.topicId));
    must(await assign(x.topicId, ["aWorker1"]));
    expect(await talk(x.topicId, ["aWorker1"], addDays(day, -10))).toMatchObject({ ok: false });
    // Am selben Tag gibt es schon ein (verbrauchtes) Gespräch.
    expect(await talk(x.topicId, ["aWorker1"])).toMatchObject({ ok: false });
    expect((await t.owner.select().from(trainingTalks)).length).toBe(1);
  });

  it("Nachweise bleiben auffindbar: für die Person und das Büro, auch ohne Zuweisung und archiviert", async () => {
    const x = await publishedTopic({ talkRequired: false });
    must(await assign(x.topicId, ["aWorker1"]));
    must(await pass("aWorker1", x));
    must(await sign("aWorker1", x.topicId));
    const [row] = await service.overview(t.app, ctx("aOffice"));
    must(await service.unassign(t.app, ctx("aOffice"), row?.assignmentId ?? ""));
    must(await content.setTopicArchived(t.app, ctx("aOffice"), x.topicId, true));
    expect(await service.overview(t.app, ctx("aOffice"))).toEqual([]);

    const { records } = await service.myTrainings(t.app, ctx("aWorker1"));
    expect(records.map((r) => r.title)).toEqual(["Leitern"]);
    const recordId = records[0]?.id ?? "";
    expect(await service.exportRecord(t.app, ctx("aWorker1"), recordId)).not.toBeNull();
    expect(JSON.stringify(await myDataExport(t.app, ctx("aWorker1"), id("aWorker1")))).toContain(
      '"thema":"Leitern"',
    );
    expect(await service.storedRecords(t.app, ctx("aManagement"))).toMatchObject([
      { id: recordId, displayName: SEED.users.aWorker1.displayName, title: "Leitern", cancelled: false },
    ]);
    // Nur eigene Nachweise öffnen den Inhalt, für andere bleibt er zu.
    expect((await service.myTrainings(t.app, ctx("aWorker2"))).records).toEqual([]);
    await expect(service.storedRecords(t.app, ctx("aWorker1"))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("Rückfragen: nur Unterweisende sehen und beantworten sie", async () => {
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1"]));
    const ask = { topicId: x.topicId, body: "Welche Leiter ist gemeint?" };
    must(await service.askQuestion(t.app, ctx("aWorker1"), ask));
    expect((await service.askQuestion(t.app, ctx("aWorker2"), ask)).ok).toBe(false);
    await expect(service.openInquiries(t.app, ctx("aWorker2"))).rejects.toBeInstanceOf(ForbiddenError);
    const [open] = await service.openInquiries(t.app, ctx("aOffice"));
    expect(open).toMatchObject({ body: ask.body, displayName: SEED.users.aWorker1.displayName });
    const answer = { id: open?.id ?? "", answer: "Die Stehleiter." };
    must(await service.answerInquiry(t.app, ctx("aOffice"), answer));
    expect((await service.answerInquiry(t.app, ctx("aOffice"), answer)).ok).toBe(false);
    const view = await service.myTraining(t.app, ctx("aWorker1"), x.topicId);
    expect(view?.inquiries[0]?.answer).toBe("Die Stehleiter.");
  });

  it("Protokoll enthält keine Texte und keine Namen", async () => {
    const entries = await t.owner
      .select()
      .from(auditLog)
      .where(sql`${auditLog.entityType} like 'training_%'`);
    expect(entries.length).toBeGreaterThan(10);
    const text = JSON.stringify(entries.map((e) => e.details));
    for (const secret of ["Leiter", "iVBOR", ...Object.values(SEED.users).map((u) => u.displayName)]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("Zuweisung und Listen", () => {
  it("nur veröffentlichte Themen und aktive Personen des eigenen Betriebs", async () => {
    const { id: draftOnly } = must(await content.createTopic(t.app, ctx("aOffice"), rules));
    expect((await assign(draftOnly, ["aWorker1"])).ok).toBe(false);
    const x = await publishedTopic();
    expect((await assign(x.topicId, ["bWorker1"])).ok).toBe(false);
    must(await assign(x.topicId, ["aWorker1", "bWorker1"]));
    const data = await service.assignmentData(t.app, ctx("aOffice"), x.topicId);
    expect(data?.rows.map((r) => r.userId)).toEqual([id("aWorker1")]);
    must(await service.unassign(t.app, ctx("aOffice"), data?.rows[0]?.assignmentId ?? ""));
    expect(await mine("aWorker1")).toEqual([]);
  });

  it("Unterschriftenliste: nur wer noch offen ist", async () => {
    const x = await publishedTopic({ talkRequired: false });
    must(await assign(x.topicId, ["aWorker1", "aWorker2"]));
    must(await pass("aWorker1", x));
    must(await sign("aWorker1", x.topicId));
    const list = await service.exportSignatureList(t.app, ctx("aOffice"), x.topicId);
    expect(list?.rows.map((r) => r.userId)).toEqual([id("aWorker2")]);
    expect((await service.exportOverview(t.app, ctx("aManagement"))).rows.length).toBe(2);
  });
});

describe("Heute", () => {
  it("eigene Aufgabe, wartendes Gespräch, Rückfrage, überfällige ohne Namen", async () => {
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1"], addDays(day, -1)));
    expect(await trainingToday(t.app, ctx("aWorker1"))).toMatchObject([
      { id: "training-mine", title: "Unterweisung: Leitern", href: `/unterweisungen/${x.topicId}` },
    ]);
    must(await pass("aWorker1", x));
    must(await service.askQuestion(t.app, ctx("aWorker1"), { topicId: x.topicId, body: "Wann?" }));
    expect((await trainingToday(t.app, ctx("aWorker1"))).map((i) => [i.id, i.kind])).toEqual([
      ["training-waiting", "info"],
    ]);
    const office = await trainingToday(t.app, ctx("aOffice"));
    expect(office.map((i) => i.id)).toEqual(["training-talks", "training-questions", "training-overdue"]);
    expect(JSON.stringify(office)).not.toContain(SEED.users.aWorker1.displayName);
    expect((await trainingToday(t.app, ctx("aManagement"))).map((i) => [i.id, i.kind])).toEqual([
      ["training-overdue", "info"],
    ]);
  });
});

describe("Job", () => {
  const sent: { endpoint: string; message: PushMessage }[] = [];
  const push: PushSender = async (subs, message) => {
    for (const s of subs) sent.push({ endpoint: s.endpoint, message });
    return { sent: subs.length, expired: [] };
  };
  const storage = createMemoryStorage();
  const tick = () => runTrainingTick({ jobs: t.jobs, storage, push });
  const subscribe = (key: SeedUserKey) =>
    t.owner.insert(pushSubscriptions).values({
      tenantId: A,
      userId: id(key),
      endpoint: `https://push.example.test/${key}`,
      p256dh: "x",
      auth: "x",
    });
  beforeEach(() => {
    sent.length = 0;
  });

  it("meldet fällig und überfällig je einmal, nach einem neuen Termin erneut", async () => {
    await subscribe("aWorker1");
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1", "aWorker2"]));
    expect((await tick()).notified).toBe(2);
    expect((await tick()).notified).toBe(0);
    expect(sent).toEqual([{ endpoint: "https://push.example.test/aWorker1", message: MESSAGES.due }]);
    must(await assign(x.topicId, ["aWorker1"], addDays(day, -2)));
    await tick();
    await tick();
    expect(sent.map((s) => s.message)).toEqual([MESSAGES.due, MESSAGES.overdue]);
    expect(JSON.stringify(sent)).not.toContain("Leitern");
  });

  it("nichts für gültige, archivierte und gesperrte; Antwort auf eine Rückfrage einmal", async () => {
    await subscribe("aWorker1");
    const x = await publishedTopic({ talkRequired: false });
    must(await assign(x.topicId, ["aWorker1", "aWorker2"]));
    must(await pass("aWorker1", x));
    must(await sign("aWorker1", x.topicId));
    await t.owner
      .update(users)
      .set({ status: "disabled" })
      .where(eq(users.id, id("aWorker2")));
    try {
      expect((await tick()).notified).toBe(0);
    } finally {
      await t.owner
        .update(users)
        .set({ status: "active" })
        .where(eq(users.id, id("aWorker2")));
    }
    must(await service.askQuestion(t.app, ctx("aWorker1"), { topicId: x.topicId, body: "?" }));
    const [open] = await service.openInquiries(t.app, ctx("aOffice"));
    must(await service.answerInquiry(t.app, ctx("aOffice"), { id: open?.id ?? "", answer: null }));
    must(await content.setTopicArchived(t.app, ctx("aOffice"), x.topicId, true));
    expect((await tick()).notified).toBe(1);
    expect((await tick()).notified).toBe(0);
    expect(sent.map((s) => s.message)).toEqual([MESSAGES.answer]);
  });

  it("Büro erfährt einmal von Rückfrage und offenem Gespräch, danach die Person vom Unterschreiben", async () => {
    for (const key of ["aAdmin", "aOffice", "aManagement", "aWorker1"] as const) await subscribe(key);
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1"]));
    await tick();
    sent.length = 0;
    must(await pass("aWorker1", x));
    must(await service.askQuestion(t.app, ctx("aWorker1"), { topicId: x.topicId, body: "Geheim?" }));
    const both = await Promise.all([tick(), tick()]);
    expect(both.reduce((n, s) => n + s.officeNotified, 0)).toBe(2);
    expect(sent.map((s) => [s.endpoint, s.message]).sort()).toEqual([
      ["https://push.example.test/aAdmin", OFFICE_MESSAGE(1, 1)],
      ["https://push.example.test/aOffice", OFFICE_MESSAGE(1, 1)],
    ]);
    sent.length = 0;
    must(await talk(x.topicId, ["aWorker1"]));
    await Promise.all([tick(), tick()]);
    await tick();
    expect(sent).toEqual([{ endpoint: "https://push.example.test/aWorker1", message: MESSAGES.sign }]);
    expect(JSON.stringify(sent)).not.toMatch(/Geheim|Leitern/);
  });

  it("Gespräch vor dem Quiz: weder Hinweis ans Büro noch zum Unterschreiben; eigenes zählt nicht", async () => {
    for (const key of ["aOffice", "aWorker1"] as const) await subscribe(key);
    const x = await publishedTopic();
    must(await assign(x.topicId, ["aWorker1", "aOffice"]));
    await tick();
    sent.length = 0;
    must(await talk(x.topicId, ["aWorker1"]));
    await tick();
    must(await pass("aWorker1", x));
    must(await pass("aOffice", x));
    await tick();
    expect(sent).toEqual([]);
  });

  it("Löschfristen: Nachweis mit Gespräch, nie unterschriebene, geklärte Rückfragen", async () => {
    const { topicId, versionId } = await publishedTopic();
    const years = (n: number) => new Date(Date.UTC(new Date().getUTCFullYear() - n, 5, 1));
    const record = (userId: string, passedAt: Date, signed: boolean, talkId: string | null = null) => ({
      tenantId: A,
      userId,
      topicId,
      versionId,
      passedAt,
      talkRequired: talkId !== null,
      paperRequired: false,
      talkId,
      ...(signed && { signedAt: passedAt, signatureKind: "confirmed" as const }),
    });
    const talks = await t.owner
      .insert(trainingTalks)
      .values(
        [4, 3].map((n) => ({
          tenantId: A,
          userId: id("aWorker1"),
          topicId,
          heldOn: years(n).toISOString().slice(0, 10),
          instructorUserId: id("aOffice"),
          instructorName: "Test",
        })),
      )
      .returning({ id: trainingTalks.id });
    await t.owner.insert(trainingRecords).values([
      record(id("aWorker1"), years(4), true, talks[0]?.id),
      // Drittes Folgejahr läuft noch.
      record(id("aWorker1"), years(3), true, talks[1]?.id),
      record(id("aWorker2"), years(2), false),
    ]);
    const long = new Date(Date.now() - 31 * 86_400_000);
    const inquiry = { tenantId: A, userId: id("aWorker1"), topicId, body: "?", answerNotifiedAt: long };
    await t.owner.insert(trainingQuestions).values([
      { ...inquiry, resolvedAt: long },
      { ...inquiry, resolvedAt: new Date() },
    ]);
    expect((await tick()).deleted).toBe(4);
    expect((await t.owner.select().from(trainingRecords)).map((r) => r.passedAt)).toEqual([years(3)]);
    expect((await t.owner.select().from(trainingTalks)).length).toBe(1);
    expect((await t.owner.select().from(trainingQuestions)).length).toBe(1);
    expect((await tick()).deleted).toBe(0);
  });

  it("aussortierte und abgebrochene Pakete: Dateien und Zeile weg, andere bleiben", async () => {
    const rows = await t.owner
      .insert(trainingPackages)
      .values([
        { tenantId: A, byteSize: 1, status: "deleting" },
        { tenantId: A, byteSize: 1, createdAt: new Date(Date.now() - 2 * 86_400_000) },
        { tenantId: A, byteSize: 1 },
      ])
      .returning({ id: trainingPackages.id });
    for (const { id: packageId } of rows) {
      await storage.put(`${packagePrefix(A, packageId)}file-0`, new Uint8Array(1), "x");
    }
    expect((await tick()).packagesDeleted).toBe(2);
    expect([...storage.files.keys()]).toEqual([`${packagePrefix(A, rows[2]?.id ?? randomUUID())}file-0`]);
    expect((await t.owner.select().from(trainingPackages)).length).toBe(1);
  });
});
