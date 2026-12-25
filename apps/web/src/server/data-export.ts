import {
  type AppDatabase,
  employeeLinks,
  inboxReads,
  licenseCheckPhotos,
  licenseChecks,
  licenseDrivers,
  pushMutes,
  pushQuietHours,
  pushSubscriptions,
  reminders,
  reports,
  siteAssignments,
  sites,
  type TenantContext,
  trainingAssignments,
  trainingQuestions,
  trainingRecords,
  trainingTalks,
  trainingTopics,
  userPermissions,
  writeAudit,
} from "@malerhub/db";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import { ANNOUNCEMENTS_INBOX } from "@/modules/announcements/domain";
import { formatMinute } from "@/modules/quiet-hours";
import { REPORTS_INBOX } from "@/modules/reports/badge";
import { KIND_LABEL, STATUS_WORD } from "@/modules/reports/domain";
import { myAccount } from "./account";
import { GRANT_LABELS } from "./rights";

const isGrantLabel = (p: string): p is keyof typeof GRANT_LABELS => Object.hasOwn(GRANT_LABELS, p);

/** Dateiname des Downloads (ohne Namen der Person). */
export const EXPORT_FILENAME = "malerhub-meine-daten.json";

const day = (d: Date | null) => d?.toISOString() ?? null;

const INBOX_LABEL: Record<string, string> = {
  [REPORTS_INBOX]: "Meldungen",
  [ANNOUNCEMENTS_INBOX]: "Aushänge",
};

/**
 * „Meine Daten herunterladen“ (Art. 15 Abs. 3 und Art. 20 DSGVO, für den Alltag): alles, was
 * MalerHub zur angemeldeten Person selbst gespeichert hat, als JSON. Nur eigene Zeilen, auch wenn
 * die Rolle per RLS mehr sehen dürfte. Nicht enthalten: Zeitpunkte von Anmeldungen (die App darf sie
 * nicht lesen), Fotos (nur Anzahl, Fotos sieht die Person in der App), das Audit-Log (vollständige
 * Auskunft über den Betrieb). Enthalten sind auch die Zuordnung zu einem WinWorker-Mitarbeiter und die
 * eigene Einteilung auf Baustellen. Der Download wird protokolliert (ohne Inhalte).
 */
export async function myDataExport(db: AppDatabase, ctx: TenantContext, sessionId: string, now = new Date()) {
  const account = await myAccount(db, ctx, sessionId);
  if (!account) return null;
  return db.withTenant(ctx, async (tx) => {
    const [devices] = await tx
      .select({ n: count() })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, ctx.userId));
    const mutes = await tx
      .select({ topic: pushMutes.topic })
      .from(pushMutes)
      .where(eq(pushMutes.userId, ctx.userId))
      .orderBy(asc(pushMutes.topic));
    const [quiet] = await tx
      .select({
        enabled: pushQuietHours.enabled,
        startMinute: pushQuietHours.startMinute,
        endMinute: pushQuietHours.endMinute,
        weekends: pushQuietHours.weekends,
      })
      .from(pushQuietHours)
      .where(eq(pushQuietHours.userId, ctx.userId));
    const [driver] = await tx
      .select({ requiredClasses: licenseDrivers.requiredClasses, createdAt: licenseDrivers.createdAt })
      .from(licenseDrivers)
      .where(eq(licenseDrivers.userId, ctx.userId));
    const checks = await tx
      .select({
        status: licenseChecks.status,
        createdAt: licenseChecks.createdAt,
        checkedOn: licenseChecks.checkedOn,
        reviewerName: licenseChecks.reviewerName,
        licenseClasses: licenseChecks.licenseClasses,
        licenseExpiresOn: licenseChecks.licenseExpiresOn,
        rejectionReason: licenseChecks.rejectionReason,
        rejectedAt: licenseChecks.rejectedAt,
      })
      .from(licenseChecks)
      .where(eq(licenseChecks.userId, ctx.userId))
      .orderBy(asc(licenseChecks.createdAt));
    const [photos] = await tx
      .select({ n: count() })
      .from(licenseCheckPhotos)
      .where(and(eq(licenseCheckPhotos.userId, ctx.userId), isNull(licenseCheckPhotos.discardedAt)));
    const myReports = await tx
      .select({
        kind: reports.kind,
        text: reports.text,
        status: reports.status,
        createdAt: reports.createdAt,
        doneAt: reports.doneAt,
        reply: reports.reply,
        photoKey: reports.photoKey,
        siteNumber: sites.number,
        siteName: sites.name,
      })
      .from(reports)
      .leftJoin(sites, eq(sites.id, reports.siteId))
      .where(eq(reports.createdBy, ctx.userId))
      .orderBy(asc(reports.createdAt));
    // Erinnerungen können an fremden Meldungen hängen: nur Art und Baustelle, kein Text.
    const myReminders = await tx
      .select({
        remindAt: reminders.remindAt,
        createdAt: reminders.createdAt,
        kind: reports.kind,
        siteNumber: sites.number,
        siteName: sites.name,
      })
      .from(reminders)
      .leftJoin(reports, eq(reports.id, reminders.reportId))
      .leftJoin(sites, eq(sites.id, reports.siteId))
      .where(eq(reminders.userId, ctx.userId))
      .orderBy(asc(reminders.remindAt));
    const seen = await tx
      .select({ inbox: inboxReads.inbox, seenAt: inboxReads.seenAt })
      .from(inboxReads)
      .where(eq(inboxReads.userId, ctx.userId))
      .orderBy(asc(inboxReads.inbox));
    const grants = await tx
      .select({ permission: userPermissions.permission })
      .from(userPermissions)
      .where(eq(userPermissions.userId, ctx.userId));
    // WinWorker-Zuordnung und eigene Einteilung (Zeitfenster aus dem letzten Abgleich, ADR 0032).
    const [link] = await tx
      .select({ employeeExternalId: employeeLinks.employeeExternalId, createdAt: employeeLinks.createdAt })
      .from(employeeLinks)
      .where(eq(employeeLinks.userId, ctx.userId));
    const assignments = link
      ? await tx
          .select({
            startDate: siteAssignments.startDate,
            endDate: siteAssignments.endDate,
            siteNumber: sites.number,
            siteName: sites.name,
          })
          .from(siteAssignments)
          .leftJoin(
            sites,
            and(
              eq(sites.tenantId, siteAssignments.tenantId),
              eq(sites.externalId, siteAssignments.siteExternalId),
            ),
          )
          .where(eq(siteAssignments.employeeExternalId, link.employeeExternalId))
          .orderBy(asc(siteAssignments.startDate), asc(siteAssignments.siteExternalId))
      : [];
    const trainings = await tx
      .select({ title: trainingTopics.title, dueOn: trainingAssignments.dueOn })
      .from(trainingAssignments)
      .innerJoin(trainingTopics, eq(trainingTopics.id, trainingAssignments.topicId))
      .where(eq(trainingAssignments.userId, ctx.userId))
      .orderBy(asc(trainingTopics.title));
    const trainingProofs = await tx
      .select({
        title: trainingTopics.title,
        passedAt: trainingRecords.passedAt,
        signedAt: trainingRecords.signedAt,
        signatureKind: trainingRecords.signatureKind,
        paperFiledOn: trainingRecords.paperFiledOn,
        cancelledAt: trainingRecords.cancelledAt,
      })
      .from(trainingRecords)
      .innerJoin(trainingTopics, eq(trainingTopics.id, trainingRecords.topicId))
      .where(eq(trainingRecords.userId, ctx.userId))
      .orderBy(asc(trainingRecords.passedAt));
    const talks = await tx
      .select({
        title: trainingTopics.title,
        heldOn: trainingTalks.heldOn,
        instructorName: trainingTalks.instructorName,
      })
      .from(trainingTalks)
      .innerJoin(trainingTopics, eq(trainingTopics.id, trainingTalks.topicId))
      .where(eq(trainingTalks.userId, ctx.userId))
      .orderBy(asc(trainingTalks.heldOn));
    const inquiries = await tx
      .select({
        title: trainingTopics.title,
        body: trainingQuestions.body,
        answer: trainingQuestions.answer,
        createdAt: trainingQuestions.createdAt,
        resolvedAt: trainingQuestions.resolvedAt,
      })
      .from(trainingQuestions)
      .innerJoin(trainingTopics, eq(trainingTopics.id, trainingQuestions.topicId))
      .where(eq(trainingQuestions.userId, ctx.userId))
      .orderBy(asc(trainingQuestions.createdAt));
    await writeAudit(tx, { action: "export", entityType: "user", entityId: ctx.userId });

    return {
      erstellt: now.toISOString(),
      hinweis:
        "Daten, die MalerHub zu Ihrer Person gespeichert hat. Nicht enthalten: Zeitpunkte von Anmeldungen (werden von der App nicht ausgewertet), Fotos (nur Anzahl) und das Protokoll. Vollständige Auskunft gibt Ihr Betrieb.",
      person: {
        name: account.displayName,
        email: account.email,
        rolle: account.roleLabel,
        betrieb: account.tenantName,
      },
      // Zusätzlich freigeschaltete Rechte nur für diese Person (ADR 0031).
      zustaendigkeiten: grants.flatMap((g) =>
        isGrantLabel(g.permission) ? [GRANT_LABELS[g.permission].label] : [],
      ),
      anmeldung: {
        angemeldeteGeraete: account.sessions.length,
        passkeys: account.passkeys.map((p) => ({
          name: p.name,
          synchronisiert: p.synced,
          angelegt: day(p.createdAt),
        })),
        geraeteMitBenachrichtigungen: devices?.n ?? 0,
        benachrichtigungenAus: mutes.map((m) => m.topic),
        ruhezeit: quiet
          ? {
              an: quiet.enabled,
              von: formatMinute(quiet.startMinute),
              bis: formatMinute(quiet.endMinute),
              wochenende: quiet.weekends,
            }
          : "Standard (20:00 bis 06:00 Uhr und Wochenende)",
      },
      fuehrerscheinkontrolle: driver
        ? {
            erforderlicheKlassen: driver.requiredClasses,
            seit: day(driver.createdAt),
            gespeicherteFotos: photos?.n ?? 0,
            kontrollen: checks.map((c) => ({
              status: c.status === "approved" ? "bestätigt" : c.rejectedAt ? "abgelehnt" : "offen",
              angelegt: day(c.createdAt),
              geprueftAm: c.checkedOn,
              geprueftVon: c.reviewerName,
              klassen: c.licenseClasses,
              gueltigBis: c.licenseExpiresOn,
              abgelehntAm: day(c.rejectedAt),
              ablehnungsgrund: c.rejectionReason,
            })),
          }
        : null,
      // Das Unterschriftsbild steht im Nachweis (PDF), den die Person selbst öffnen kann.
      unterweisungen: {
        zugewiesen: trainings.map((r) => ({ thema: r.title, termin: r.dueOn })),
        nachweise: trainingProofs.map((r) => ({
          thema: r.title,
          bestanden: day(r.passedAt),
          unterschrieben: day(r.signedAt),
          unterschrift:
            r.signatureKind === "drawn"
              ? "Bild der Unterschrift"
              : r.signatureKind === "confirmed"
                ? "per Knopf bestätigt"
                : null,
          papierlisteAbgelegt: r.paperFiledOn,
          storniert: day(r.cancelledAt),
        })),
        gespraeche: talks.map((r) => ({ thema: r.title, am: r.heldOn, unterwiesenVon: r.instructorName })),
        rueckfragen: inquiries.map((r) => ({
          thema: r.title,
          frage: r.body,
          antwort: r.answer,
          gestellt: day(r.createdAt),
          geklaert: day(r.resolvedAt),
        })),
      },
      winworker: link
        ? {
            mitarbeiterSchluessel: link.employeeExternalId,
            zugeordnetSeit: day(link.createdAt),
            einteilung: assignments.map((a) => ({
              baustelle: a.siteNumber ? `${a.siteNumber} – ${a.siteName}` : null,
              von: a.startDate,
              bis: a.endDate,
            })),
          }
        : null,
      erinnerungen: myReminders.map((r) => ({
        zeitpunkt: day(r.remindAt),
        angelegt: day(r.createdAt),
        meldung: r.kind ? KIND_LABEL[r.kind] : null,
        baustelle: r.siteNumber ? `${r.siteNumber} – ${r.siteName}` : null,
      })),
      zuletztAngesehen: seen.map((s) => ({
        bereich: INBOX_LABEL[s.inbox] ?? s.inbox,
        zeitpunkt: day(s.seenAt),
      })),
      meldungen: myReports.map((r) => ({
        art: KIND_LABEL[r.kind],
        text: r.text,
        baustelle: r.siteNumber ? `${r.siteNumber} – ${r.siteName}` : null,
        status: STATUS_WORD[r.status],
        gemeldet: day(r.createdAt),
        erledigt: day(r.doneAt),
        antwortVomBuero: r.reply,
        mitFoto: r.photoKey !== null,
      })),
    };
  });
}

export type MyDataExport = NonNullable<Awaited<ReturnType<typeof myDataExport>>>;
