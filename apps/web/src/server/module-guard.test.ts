import { randomUUID } from "node:crypto";
import { tenants } from "@malerhub/db";
import { createTestDatabase, SEED, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as announcements from "@/modules/announcements/service";
import * as licenseCheck from "@/modules/license-check/service";
import * as reports from "@/modules/reports/service";
import * as trainingContent from "@/modules/training/content";
import * as training from "@/modules/training/service";
import { ModuleDisabledError, withModule } from "./module-guard";
import { createMemoryStorage } from "./storage/types";

let t: TestDatabase;
const B = SEED.tenants.b.id;
const admin = seedContext("bAdmin");
const worker = seedContext("bWorker1");
const id = randomUUID();

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

async function setModules(modules: string[]) {
  await t.owner.update(tenants).set({ settings: { modules } }).where(eq(tenants.id, B));
}

const topicRules = {
  title: "Leitern",
  intervalMonths: 12,
  hazardous: false,
  talkRequired: true,
  paperRequired: false,
  videoUrl: null,
};

type Calls = Record<string, () => Promise<unknown>>;

/** Jede Service-Funktion eines Moduls mit gültigen Rechten aufgerufen. */
const CALLS: { moduleId: string; exports: Record<string, unknown>; skip: string[]; calls: () => Calls }[] = [
  {
    moduleId: "reports",
    exports: reports,
    // Reine Funktion ohne Datenbank.
    skip: ["storagePrefix"],
    calls: () => ({
      siteOptions: () => reports.siteOptions(t.app, worker),
      isDuplicate: () => reports.isDuplicate(t.app, worker, id),
      createReport: () =>
        reports.createReport(t.app, worker, {
          kind: "damage",
          text: "Kratzer",
          siteId: null,
          idempotencyKey: randomUUID(),
          photo: null,
        }),
      myReports: () => reports.myReports(t.app, worker),
      reportSiteFilterOptions: () => reports.reportSiteFilterOptions(t.app, admin, "open"),
      myReminders: () => reports.myReminders(t.app, worker, [id]),
      setReminder: () => reports.setReminder(t.app, worker, { reportId: id, preset: "1h" }),
      clearReminder: () => reports.clearReminder(t.app, worker, id),
      listSiteReports: () => reports.listSiteReports(t.app, admin, id),
      listReports: () => reports.listReports(t.app, admin, { status: "open" }),
      listReportBoard: () => reports.listReportBoard(t.app, admin, {}),
      setReportStatus: () => reports.setReportStatus(t.app, admin, { reportId: id, status: "done" }),
      reportPhotoKey: () => reports.reportPhotoKey(t.app, admin, id),
    }),
  },
  {
    moduleId: "license-check",
    exports: licenseCheck,
    // Aufräumen nach dem Commit (löscht nur verworfene Dateien) bleibt auch bei ausgeschaltetem Modul möglich.
    skip: ["purgeDiscardedPhotos"],
    calls: () => ({
      overview: () => licenseCheck.overview(t.app, admin),
      exportOverview: () => licenseCheck.exportOverview(t.app, admin),
      myCheck: () => licenseCheck.myCheck(t.app, worker),
      saveDriver: () =>
        licenseCheck.saveDriver(t.app, admin, { userId: SEED.users.bWorker1.id, requiredClasses: ["B"] }),
      removeDriver: () => licenseCheck.removeDriver(t.app, admin, SEED.users.bWorker1.id),
      saveSettings: () =>
        licenseCheck.saveSettings(t.app, admin, { intervalMonths: 6, responsibleUserId: null }),
      photoUploadTarget: () => licenseCheck.photoUploadTarget(t.app, worker, id, randomUUID()),
      recordPhoto: () =>
        licenseCheck.recordPhoto(t.app, worker, {
          checkId: id,
          side: "front",
          idempotencyKey: randomUUID(),
          storageKey: "x",
          byteSize: 1,
        }),
      reviewData: () => licenseCheck.reviewData(t.app, admin, id),
      photoForReview: () => licenseCheck.photoForReview(t.app, admin, id),
      approveCheck: () =>
        licenseCheck.approveCheck(t.app, admin, {
          checkId: id,
          checkedOn: "2026-01-02",
          licenseClasses: ["B"],
          licenseExpiresOn: null,
        }),
      rejectCheck: () => licenseCheck.rejectCheck(t.app, admin, { checkId: id, reason: "unscharf" }),
      managementData: () => licenseCheck.managementData(t.app, admin),
    }),
  },
  {
    moduleId: "announcements",
    exports: announcements,
    skip: [],
    calls: () => ({
      listAnnouncements: () => announcements.listAnnouncements(t.app, worker),
      getAnnouncement: () => announcements.getAnnouncement(t.app, admin, id),
      createAnnouncement: () =>
        announcements.createAnnouncement(t.app, admin, {
          title: "Hinweis",
          body: "Text",
          pinned: false,
          expiresOn: null,
        }),
      updateAnnouncement: () =>
        announcements.updateAnnouncement(
          t.app,
          admin,
          id,
          { title: "Hinweis", body: "Text", pinned: false, expiresOn: null },
          { revision: 0, photo: { action: "keep" } },
        ),
      createAnnouncementWithPhoto: () =>
        announcements.createAnnouncementWithPhoto(
          t.app,
          admin,
          { title: "Hinweis", body: "Text", pinned: false, expiresOn: null, photoAlt: "Lageplan" },
          {
            idempotencyKey: randomUUID(),
            photo: { key: `announcements/x/${randomUUID()}`, thumbKey: "announcements/x/t", byteSize: 1 },
          },
        ),
      announcementPhotoKey: () => announcements.announcementPhotoKey(t.app, worker, id, "photo"),
      isProcessed: () => announcements.isProcessed(t.app, admin, id),
      isPhotoReferenced: () => announcements.isPhotoReferenced(t.app, admin, "x"),
      deleteAnnouncement: () => announcements.deleteAnnouncement(t.app, admin, id),
    }),
  },
  {
    moduleId: "training",
    exports: { ...training, ...trainingContent },
    skip: [],
    calls: () => ({
      myTrainings: () => training.myTrainings(t.app, worker),
      myTraining: () => training.myTraining(t.app, worker, id),
      submitQuiz: () => training.submitQuiz(t.app, worker, { topicId: id, versionId: id, answers: [] }),
      completePackage: () => training.completePackage(t.app, worker, { topicId: id, versionId: id }),
      signRecord: () => training.signRecord(t.app, worker, id, { kind: "confirmed" }),
      askQuestion: () => training.askQuestion(t.app, worker, { topicId: id, body: "?" }),
      overview: () => training.overview(t.app, admin),
      assignmentData: () => training.assignmentData(t.app, admin, id),
      assign: () =>
        training.assign(t.app, admin, {
          topicId: id,
          userIds: [SEED.users.bWorker1.id],
          dueOn: "2026-12-24",
          intervalMonths: null,
        }),
      unassign: () => training.unassign(t.app, admin, id),
      talkCandidates: () => training.talkCandidates(t.app, admin),
      confirmTalk: () =>
        training.confirmTalk(t.app, admin, {
          topicId: id,
          userIds: [SEED.users.bWorker1.id],
          heldOn: "2026-01-02",
        }),
      withdrawTalk: () => training.withdrawTalk(t.app, admin, id),
      openInquiries: () => training.openInquiries(t.app, admin),
      answerInquiry: () => training.answerInquiry(t.app, admin, { id, answer: null }),
      filePaper: () => training.filePaper(t.app, admin, id),
      cancelRecord: () => training.cancelRecord(t.app, admin, id),
      exportOverview: () => training.exportOverview(t.app, admin),
      storedRecords: () => training.storedRecords(t.app, admin),
      openForInstructor: () => training.openForInstructor(t.app, admin),
      exportSignatureList: () => training.exportSignatureList(t.app, admin, id),
      exportRecord: () => training.exportRecord(t.app, worker, id),
      listTopics: () => trainingContent.listTopics(t.app, admin),
      getTopic: () => trainingContent.getTopic(t.app, admin, id),
      createTopic: () => trainingContent.createTopic(t.app, admin, topicRules),
      listTemplates: () => trainingContent.listTemplates(t.app, admin),
      createFromTemplates: () => trainingContent.createFromTemplates(t.app, admin, ["leitern"]),
      updateTopic: () => trainingContent.updateTopic(t.app, admin, id, topicRules),
      setTopicArchived: () => trainingContent.setTopicArchived(t.app, admin, id, true),
      deleteTopic: () => trainingContent.deleteTopic(t.app, admin, id),
      saveDraft: () =>
        trainingContent.saveDraft(t.app, admin, id, 0, { kind: "quiz", body: "", questions: [] }),
      startDraft: () => trainingContent.startDraft(t.app, admin, id),
      discardDraft: () => trainingContent.discardDraft(t.app, admin, id),
      publishDraft: () => trainingContent.publishDraft(t.app, admin, id, 0),
      beginPackage: () => trainingContent.beginPackage(t.app, admin, id, 1),
      pendingPackageSize: () => trainingContent.pendingPackageSize(t.app, admin, id),
      attachPackage: () =>
        trainingContent.attachPackage(t.app, admin, {
          topicId: id,
          packageId: id,
          title: "",
          launch: "a.html",
          fileCount: 1,
        }),
      rejectPackage: () => trainingContent.rejectPackage(t.app, admin, id),
    }),
  },
];

describe("Modulschalter in den Service-Funktionen (B2)", () => {
  for (const { moduleId, exports, skip, calls } of CALLS) {
    it(`${moduleId}: jede Service-Funktion ist erfasst`, () => {
      const functions = Object.entries(exports)
        .filter(([, value]) => typeof value === "function")
        .map(([name]) => name)
        .filter((name) => !skip.includes(name));
      expect(Object.keys(calls()).sort()).toEqual(functions.sort());
    });

    it(`${moduleId}: ausgeschaltet lehnt jede Service-Funktion ab, eingeschaltet nicht`, async () => {
      const others = CALLS.map((c) => c.moduleId).filter((m) => m !== moduleId);
      await setModules(others);
      for (const [name, call] of Object.entries(calls())) {
        await expect(call(), name).rejects.toBeInstanceOf(ModuleDisabledError);
      }
      // Kein Schreibzugriff trotz Ablehnung (die Prüfung läuft vor allem anderen in derselben Transaktion).
      await setModules([...others, moduleId]);
      for (const [name, call] of Object.entries(calls())) {
        await expect(
          call().then(
            () => "ok",
            (e: unknown) => e,
          ),
          name,
        ).resolves.not.toBeInstanceOf(ModuleDisabledError);
      }
    });
  }

  it("prüft den eigenen Betrieb, nicht einen anderen", async () => {
    await setModules([]);
    const fromA = withModule(t.app, seedContext("aAdmin"), "reports", async () => "ok");
    await expect(fromA).resolves.toBe("ok");
    await expect(withModule(t.app, admin, "reports", async () => "ok")).rejects.toThrow(ModuleDisabledError);
    await setModules(["reports", "license-check", "announcements", "training"]);
  });

  it("Speicher-Aufräumen bleibt ohne Modul möglich", async () => {
    await setModules([]);
    await expect(licenseCheck.purgeDiscardedPhotos(t.app, admin, createMemoryStorage(), [])).resolves.toBe(0);
    await setModules(["reports", "license-check", "announcements", "training"]);
  });
});
