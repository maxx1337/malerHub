import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ForbiddenError, PERMISSIONS, type Permission } from "@malerhub/auth";
import type { RoleKey, TenantContext } from "@malerhub/db";
import { createTestDatabase, type SeedUserKey, seedContext, type TestDatabase } from "@malerhub/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as announcements from "@/modules/announcements/service";
import * as licenseCheck from "@/modules/license-check/service";
import * as reportsOffice from "@/modules/reports/office-view";
import * as reports from "@/modules/reports/service";
import * as trainingContent from "@/modules/training/content";
import * as training from "@/modules/training/service";
import * as account from "./account";
import * as auditView from "./audit-view";
import * as dataExport from "./data-export";
import * as imports from "./imports";
import * as pushSubscriptions from "./push-subscriptions";
import * as sitePlan from "./site-plan";
import * as sites from "./sites";
import * as team from "./team";

/**
 * Einheitliche Rollenprüfung (B5, Regel in docs/architecture.md). Jede Service-Funktion ist genau
 * einer Gruppe zugeordnet; neue Funktionen müssen hier eingetragen werden.
 * - `ROLE_CHECKED`: liest oder ändert fremde Daten, ruft selbst `authorize(ctx, "<recht>")` auf.
 * - `OWN_DATA`: nur eigene Zeilen (Filter auf `ctx.userId` und RLS), kein Recht nötig.
 * - `EVERYONE`: für jede Rolle im Betrieb lesbar, es gibt kein Recht dafür.
 * - `MIXED`: eigene Daten ohne Recht, fremde nur mit `can(...)`.
 * - `HELPERS`: ohne eigene Prüfung, nur mit Daten aus einem geprüften Aufruf oder ohne Datenbank.
 */

const SOURCES: Record<string, { path: string; exports: Record<string, unknown> }> = {
  reports: { path: "../modules/reports/service.ts", exports: reports },
  reportsOffice: { path: "../modules/reports/office-view.ts", exports: reportsOffice },
  licenseCheck: { path: "../modules/license-check/service.ts", exports: licenseCheck },
  announcements: { path: "../modules/announcements/service.ts", exports: announcements },
  training: { path: "../modules/training/service.ts", exports: training },
  trainingContent: { path: "../modules/training/content.ts", exports: trainingContent },
  sites: { path: "./sites.ts", exports: sites },
  sitePlan: { path: "./site-plan.ts", exports: sitePlan },
  team: { path: "./team.ts", exports: team },
  imports: { path: "./imports.ts", exports: imports },
  auditView: { path: "./audit-view.ts", exports: auditView },
  pushSubscriptions: { path: "./push-subscriptions.ts", exports: pushSubscriptions },
  account: { path: "./account.ts", exports: account },
  dataExport: { path: "./data-export.ts", exports: dataExport },
};

let t: TestDatabase;
const id = () => randomUUID();
const announcement = { title: "Hinweis", body: "Text", pinned: false, expiresOn: null };
const topicRules = {
  title: "Leitern",
  intervalMonths: 12,
  hazardous: false,
  talkRequired: true,
  paperRequired: false,
  videoUrl: null,
};
const photoUpload = () => ({
  idempotencyKey: id(),
  photo: { key: `announcements/x/${id()}`, thumbKey: `announcements/x/${id()}`, byteSize: 1 },
});

const ROLE_CHECKED: Record<
  string,
  { permission: Permission; call: (ctx: TenantContext) => Promise<unknown> }
> = {
  "reports.siteOptions": { permission: "sites.view", call: (c) => reports.siteOptions(t.app, c) },
  "sites.getSite": { permission: "sites.view", call: (c) => sites.getSite(t.app, c, id()) },
  "reports.reportSiteFilterOptions": {
    permission: "reports.view",
    call: (c) => reports.reportSiteFilterOptions(t.app, c, "open"),
  },
  "reports.listReports": {
    permission: "reports.view",
    call: (c) => reports.listReports(t.app, c, { status: "open" }),
  },
  "reports.listReportBoard": {
    permission: "reports.view",
    call: (c) => reports.listReportBoard(t.app, c, {}),
  },
  "reportsOffice.openReportCount": {
    permission: "reports.view",
    call: (c) => reportsOffice.openReportCount(t.app, c),
  },
  "reportsOffice.reportStatusOf": {
    permission: "reports.view",
    call: (c) => reportsOffice.reportStatusOf(t.app, c, id()),
  },
  "reports.setReportStatus": {
    permission: "reports.manage",
    call: (c) => reports.setReportStatus(t.app, c, { reportId: id(), status: "done" }),
  },
  "licenseCheck.overview": { permission: "license.view", call: (c) => licenseCheck.overview(t.app, c) },
  "licenseCheck.exportOverview": {
    permission: "license.view",
    call: (c) => licenseCheck.exportOverview(t.app, c),
  },
  "licenseCheck.saveDriver": {
    permission: "license.manage",
    call: (c) => licenseCheck.saveDriver(t.app, c, { userId: id(), requiredClasses: ["B"] }),
  },
  "licenseCheck.removeDriver": {
    permission: "license.manage",
    call: (c) => licenseCheck.removeDriver(t.app, c, id()),
  },
  "licenseCheck.saveSettings": {
    permission: "license.manage",
    call: (c) => licenseCheck.saveSettings(t.app, c, { intervalMonths: 6, responsibleUserId: null }),
  },
  "licenseCheck.reviewData": {
    permission: "license.review",
    call: (c) => licenseCheck.reviewData(t.app, c, id()),
  },
  "licenseCheck.photoForReview": {
    permission: "license.review",
    call: (c) => licenseCheck.photoForReview(t.app, c, id()),
  },
  "licenseCheck.approveCheck": {
    permission: "license.review",
    call: (c) =>
      licenseCheck.approveCheck(t.app, c, {
        checkId: id(),
        checkedOn: "2026-01-02",
        licenseClasses: ["B"],
        licenseExpiresOn: null,
      }),
  },
  "licenseCheck.rejectCheck": {
    permission: "license.review",
    call: (c) => licenseCheck.rejectCheck(t.app, c, { checkId: id(), reason: "unscharf" }),
  },
  "licenseCheck.managementData": {
    permission: "license.manage",
    call: (c) => licenseCheck.managementData(t.app, c),
  },
  "announcements.getAnnouncement": {
    permission: "announcements.manage",
    call: (c) => announcements.getAnnouncement(t.app, c, id()),
  },
  "announcements.createAnnouncement": {
    permission: "announcements.manage",
    call: (c) => announcements.createAnnouncement(t.app, c, announcement),
  },
  "announcements.updateAnnouncement": {
    permission: "announcements.manage",
    call: (c) =>
      announcements.updateAnnouncement(t.app, c, id(), announcement, {
        revision: 0,
        photo: { action: "keep" },
      }),
  },
  "announcements.createAnnouncementWithPhoto": {
    permission: "announcements.manage",
    call: (c) =>
      announcements.createAnnouncementWithPhoto(
        t.app,
        c,
        { ...announcement, photoAlt: "Lageplan" },
        photoUpload(),
      ),
  },
  "announcements.isProcessed": {
    permission: "announcements.manage",
    call: (c) => announcements.isProcessed(t.app, c, id()),
  },
  "announcements.isPhotoReferenced": {
    permission: "announcements.manage",
    call: (c) => announcements.isPhotoReferenced(t.app, c, "x"),
  },
  "announcements.deleteAnnouncement": {
    permission: "announcements.manage",
    call: (c) => announcements.deleteAnnouncement(t.app, c, id()),
  },
  "training.overview": { permission: "training.view", call: (c) => training.overview(t.app, c) },
  "training.assignmentData": {
    permission: "training.manage",
    call: (c) => training.assignmentData(t.app, c, id()),
  },
  "training.assign": {
    permission: "training.manage",
    call: (c) =>
      training.assign(t.app, c, {
        topicId: id(),
        userIds: [id()],
        dueOn: "2026-12-24",
        intervalMonths: null,
      }),
  },
  "training.storedRecords": {
    permission: "training.view",
    call: (c) => training.storedRecords(t.app, c),
  },
  "training.unassign": { permission: "training.manage", call: (c) => training.unassign(t.app, c, id()) },
  "training.talkCandidates": {
    permission: "training.instruct",
    call: (c) => training.talkCandidates(t.app, c),
  },
  "training.confirmTalk": {
    permission: "training.instruct",
    call: (c) => training.confirmTalk(t.app, c, { topicId: id(), userIds: [id()], heldOn: "2026-01-02" }),
  },
  "training.withdrawTalk": {
    permission: "training.instruct",
    call: (c) => training.withdrawTalk(t.app, c, id()),
  },
  "training.openInquiries": {
    permission: "training.instruct",
    call: (c) => training.openInquiries(t.app, c),
  },
  "training.answerInquiry": {
    permission: "training.instruct",
    call: (c) => training.answerInquiry(t.app, c, { id: id(), answer: null }),
  },
  "training.filePaper": { permission: "training.manage", call: (c) => training.filePaper(t.app, c, id()) },
  "training.cancelRecord": {
    permission: "training.manage",
    call: (c) => training.cancelRecord(t.app, c, id()),
  },
  "training.exportOverview": { permission: "training.view", call: (c) => training.exportOverview(t.app, c) },
  "training.exportSignatureList": {
    permission: "training.view",
    call: (c) => training.exportSignatureList(t.app, c, id()),
  },
  "trainingContent.listTopics": {
    permission: "training.manage",
    call: (c) => trainingContent.listTopics(t.app, c),
  },
  "trainingContent.getTopic": {
    permission: "training.manage",
    call: (c) => trainingContent.getTopic(t.app, c, id()),
  },
  "trainingContent.createTopic": {
    permission: "training.manage",
    call: (c) => trainingContent.createTopic(t.app, c, topicRules),
  },
  "trainingContent.listTemplates": {
    permission: "training.manage",
    call: (c) => trainingContent.listTemplates(t.app, c),
  },
  "trainingContent.createFromTemplates": {
    permission: "training.manage",
    call: (c) => trainingContent.createFromTemplates(t.app, c, ["leitern"]),
  },
  "trainingContent.updateTopic": {
    permission: "training.manage",
    call: (c) => trainingContent.updateTopic(t.app, c, id(), topicRules),
  },
  "trainingContent.setTopicArchived": {
    permission: "training.manage",
    call: (c) => trainingContent.setTopicArchived(t.app, c, id(), true),
  },
  "trainingContent.deleteTopic": {
    permission: "training.manage",
    call: (c) => trainingContent.deleteTopic(t.app, c, id()),
  },
  "trainingContent.saveDraft": {
    permission: "training.manage",
    call: (c) => trainingContent.saveDraft(t.app, c, id(), 0, { kind: "quiz", body: "", questions: [] }),
  },
  "trainingContent.startDraft": {
    permission: "training.manage",
    call: (c) => trainingContent.startDraft(t.app, c, id()),
  },
  "trainingContent.discardDraft": {
    permission: "training.manage",
    call: (c) => trainingContent.discardDraft(t.app, c, id()),
  },
  "trainingContent.publishDraft": {
    permission: "training.manage",
    call: (c) => trainingContent.publishDraft(t.app, c, id(), 0),
  },
  "trainingContent.beginPackage": {
    permission: "training.manage",
    call: (c) => trainingContent.beginPackage(t.app, c, id(), 1),
  },
  "trainingContent.pendingPackageSize": {
    permission: "training.manage",
    call: (c) => trainingContent.pendingPackageSize(t.app, c, id()),
  },
  "trainingContent.attachPackage": {
    permission: "training.manage",
    call: (c) =>
      trainingContent.attachPackage(t.app, c, {
        topicId: id(),
        packageId: id(),
        title: "",
        launch: "a.html",
        fileCount: 1,
      }),
  },
  "trainingContent.rejectPackage": {
    permission: "training.manage",
    call: (c) => trainingContent.rejectPackage(t.app, c, id()),
  },
  "sites.listSites": { permission: "sites.view", call: (c) => sites.listSites(t.app, c) },
  "sites.searchSites": { permission: "sites.view", call: (c) => sites.searchSites(t.app, c, "Test", 5) },
  "team.listTeam": { permission: "users.view", call: (c) => team.listTeam(t.app, c) },
  "team.createUser": {
    permission: "users.create",
    call: (c) => team.createUser(t.app, c, { displayName: "Rollen Test", roleKey: "worker", email: null }),
  },
  "team.createInvite": {
    permission: "invitations.create",
    call: (c) => team.createInvite(t.app, c, id(), "https://app.example.test"),
  },
  "team.resetLogin": { permission: "invitations.create", call: (c) => team.resetLogin(t.app, c, id()) },
  "team.changeRole": { permission: "users.manage", call: (c) => team.changeRole(t.app, c, id(), "worker") },
  "team.setUserStatus": {
    permission: "users.manage",
    call: (c) => team.setUserStatus(t.app, c, id(), "active"),
  },
  "team.deleteUser": { permission: "users.delete", call: (c) => team.deleteUser(t.app, c, id()) },
  "imports.listImportRuns": { permission: "imports.manage", call: (c) => imports.listImportRuns(t.app, c) },
  "imports.reviewHeldRun": {
    permission: "imports.manage",
    call: (c) => imports.reviewHeldRun(t.app, c, id(), "discard"),
  },
  "auditView.listAuditLog": { permission: "audit.view", call: (c) => auditView.listAuditLog(t.app, c, {}) },
  "sitePlan.myAssignments": {
    permission: "sites.view",
    call: (c) => sitePlan.myAssignments(t.app, c, { from: "2027-01-01", to: "2027-01-07" }),
  },
  "sitePlan.siteAssignmentFor": {
    permission: "sites.view",
    call: (c) => sitePlan.siteAssignmentFor(t.app, c, id()),
  },
  "sitePlan.siteContactsFor": {
    permission: "sites.view",
    call: (c) => sitePlan.siteContactsFor(t.app, c, id()),
  },
  "sitePlan.siteItemsFor": { permission: "sites.view", call: (c) => sitePlan.siteItemsFor(t.app, c, id()) },
  "sitePlan.siteMaterialsFor": {
    permission: "sites.view",
    call: (c) => sitePlan.siteMaterialsFor(t.app, c, id()),
  },
};

const OWN_DATA = [
  "reports.isDuplicate",
  "reports.createReport",
  "reports.myReports",
  "reports.listSiteReports",
  "reports.myReminders",
  "reports.setReminder",
  "reports.clearReminder",
  "licenseCheck.myCheck",
  "licenseCheck.photoUploadTarget",
  "licenseCheck.recordPhoto",
  "training.myTrainings",
  "training.myTraining",
  "training.submitQuiz",
  "training.completePackage",
  "training.signRecord",
  "training.askQuestion",
  "pushSubscriptions.isPushRegistered",
  "pushSubscriptions.deletePushSubscription",
  "pushSubscriptions.storePushSubscription",
  "account.myAccount",
  "account.signOutOtherSessions",
  "dataExport.myDataExport",
];
const EVERYONE = ["announcements.announcementPhotoKey", "announcements.listAnnouncements"];
const MIXED = ["training.openForInstructor", "reports.reportPhotoKey", "training.exportRecord"];
const HELPERS = [
  // Reine Funktionen ohne Datenbank.
  "reports.storagePrefix",
  "auditView.isAuditAction",
  "auditView.isAuditEntity",
  "auditView.isAuditPeriod",
  "sites.isSiteSort",
  // SQL-Baustein für Policies und Abfragen, kein Datenzugriff.
  "sitePlan.assignedToSiteSql",
  // Löscht nur Dateien, deren Schlüssel ein geprüfter Aufruf geliefert hat.
  "licenseCheck.purgeDiscardedPhotos",
  // Läuft in der Transaktion einer geprüften Funktion.
  "team.manageableTarget",
];

const ROLE_USERS: Record<RoleKey, SeedUserKey> = {
  admin: "aAdmin",
  office: "aOffice",
  management: "aManagement",
  worker: "aWorker1",
};

beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t?.close();
});

describe("Rollenprüfung in der Use-Case-Schicht (B5)", () => {
  it("jede Service-Funktion ist genau einer Gruppe zugeordnet", () => {
    const declared = [...Object.keys(ROLE_CHECKED), ...OWN_DATA, ...EVERYONE, ...MIXED, ...HELPERS];
    expect(new Set(declared).size).toBe(declared.length);
    const exported = Object.entries(SOURCES).flatMap(([prefix, { exports }]) =>
      Object.entries(exports)
        .filter(
          ([, value]) => typeof value === "function" && !/^[A-Z]/.test((value as { name: string }).name),
        )
        .map(([name]) => `${prefix}.${name}`),
    );
    expect(declared.sort()).toEqual(exported.sort());
  });

  it("Funktionen mit Recht rufen `authorize` mit genau diesem Recht auf, die anderen nicht", () => {
    for (const [prefix, { path }] of Object.entries(SOURCES)) {
      const source = readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
      const parts = source.split(/^export (?:async )?function (\w+)/m);
      for (let i = 1; i < parts.length; i += 2) {
        const key = `${prefix}.${parts[i]}`;
        const found = [...(parts[i + 1] ?? "").matchAll(/authorize\(\s*ctx,\s*"([\w.]+)"\s*\)/g)].map(
          (m) => m[1],
        );
        expect(found, key).toEqual(ROLE_CHECKED[key] ? [ROLE_CHECKED[key].permission] : []);
      }
    }
  });

  for (const role of Object.keys(ROLE_USERS) as RoleKey[]) {
    it(`Rolle ${role}: abgewiesen genau ohne das Recht aus permissions.ts`, async () => {
      const ctx = seedContext(ROLE_USERS[role]);
      for (const [key, { permission, call }] of Object.entries(ROLE_CHECKED)) {
        const allowed = (PERMISSIONS[permission] as readonly RoleKey[]).includes(role);
        const outcome = await call(ctx).then(
          () => "ok",
          (error: unknown) => error,
        );
        if (allowed) expect(outcome, key).not.toBeInstanceOf(ForbiddenError);
        else expect(outcome, key).toBeInstanceOf(ForbiddenError);
      }
    });
  }
});
