import "server-only";
import { errorName } from "@/lib/error-name";
import { runAnnouncementsTick } from "@/modules/announcements/jobs";
import { runLicenseCheckTick } from "@/modules/license-check/jobs";
import { runQuietRelease } from "@/modules/quiet-release-job";
import { runReportsTick } from "@/modules/reports/jobs";
import { runRemindersTick } from "@/modules/reports/reminders-job";
import { runTrainingTick } from "@/modules/training/jobs";
import { runCleanup } from "./cleanup-job";
import { jobsDb, newJobQueue, type PgBoss } from "./db";
import { serverEnv } from "./env";
import { createJobMonitor, type JobRun, monitoredJob, unknownPingJobs } from "./job-monitor";
import { mailer } from "./mail";
import { type JobsOverview, toQueueInfos } from "./operator-health";
import { webPushSender } from "./push";
import { fileStorage } from "./storage";
import { runWinworkerApply } from "./winworker-apply";
import { notifyPlanChanged, runImportNotices } from "./winworker-notices";

/**
 * Hintergrund-Jobs mit pg-boss (ADR 0019). Läuft im App-Prozess (gestartet aus `instrumentation.ts`),
 * pg-boss sorgt dafür, dass jeder geplante Lauf auch bei mehreren Instanzen nur einmal ausgeführt wird.
 * Handler sind reine, idempotente Funktionen (in Vitest direkt getestet).
 */
export const QUEUES = {
  licenseCheck: "license-check-tick",
  cleanup: "cleanup-daily",
  winworkerApply: "winworker-apply",
  reports: "reports-tick",
  announcements: "announcements-tick",
  training: "training-tick",
  quietRelease: "quiet-hours-release",
  reminders: "reminders-tick",
} as const;

const TZ = "Europe/Berlin";
/** Versuche nach dem ersten Fehlschlag (alle Queues), nur beim Anlegen der Queues; der Monitor liest es aus dem Job. */
const RETRY_LIMIT = 3;
const globalForJobs = globalThis as unknown as { __malerhubJobs?: Promise<PgBoss | null> };

async function start(): Promise<PgBoss> {
  const env = serverEnv();
  const boss = newJobQueue();
  // pg-Fehlermeldungen können Werte enthalten: nur die Art loggen.
  boss.on("error", (error) => console.error(`Jobs: Fehler (${errorName(error)})`));
  // Nach einem Neustart des Servers ist die Datenbank oft noch nicht bereit: rund 30 Sekunden lang erneut versuchen.
  await boss.start({ attempts: 6 });

  // Ping nach Erfolg, Alarm nach dem letzten gescheiterten Versuch (docs/operations.md).
  const monitor = createJobMonitor({ pingUrls: env.JOB_PING_URLS, alertUrl: env.ALERT_WEBHOOK_URL });
  const unknown = unknownPingJobs(env.JOB_PING_URLS ?? {}, Object.values(QUEUES));
  if (unknown.length > 0) console.warn(`Jobs: JOB_PING_URLS nennt unbekannte Jobs (${unknown.join(", ")})`);
  // Mit Metadaten: Versuch und Wiederholungslimit kommen vom Job selbst (gilt auch nach `updateQueue`).
  const work = (name: string, run: JobRun) =>
    boss.work(name, { includeMetadata: true }, monitoredJob(monitor, name, run));

  await boss.createQueue(QUEUES.licenseCheck, {
    policy: "singleton",
    retryLimit: RETRY_LIMIT,
    retryDelay: 60,
  });
  await boss.createQueue(QUEUES.cleanup, { policy: "singleton", retryLimit: RETRY_LIMIT, retryDelay: 300 });
  await boss.schedule(QUEUES.licenseCheck, "*/30 * * * *", null, { tz: TZ });
  // „stately“: höchstens ein wartender und ein laufender Job. Anstoßen während eines Laufs reiht genau
  // einen Folgelauf ein (z. B. Baustellen kommen kurz nach den Kunden), weiteres Anstoßen fällt weg.
  await boss.createQueue(QUEUES.winworkerApply, {
    policy: "stately",
    retryLimit: RETRY_LIMIT,
    retryDelay: 60,
  });
  await boss.schedule(QUEUES.cleanup, "15 3 * * *", null, { tz: TZ });
  // Sicherheitsnetz; normalerweise stößt die Import-API die Übernahme direkt an.
  await boss.schedule(QUEUES.winworkerApply, "*/15 * * * *", null, { tz: TZ });
  // Meldungen: sofort nach jeder neuen Meldung (stately: kein Anstoßen geht verloren), sonst alle 15 min.
  await boss.createQueue(QUEUES.reports, { policy: "stately", retryLimit: RETRY_LIMIT, retryDelay: 60 });
  await boss.schedule(QUEUES.reports, "*/15 * * * *", null, { tz: TZ });
  // Aushänge: sofort nach jedem neuen Aushang, sonst alle 15 min (Ablauf löschen).
  await boss.createQueue(QUEUES.announcements, {
    policy: "stately",
    retryLimit: RETRY_LIMIT,
    retryDelay: 60,
  });
  await boss.schedule(QUEUES.announcements, "*/15 * * * *", null, { tz: TZ });
  // Unterweisungen: sofort nach Zuweisung oder Antwort, sonst alle 30 min (Fälligkeit, Löschfristen).
  await boss.createQueue(QUEUES.training, { policy: "stately", retryLimit: RETRY_LIMIT, retryDelay: 60 });
  await boss.schedule(QUEUES.training, "*/30 * * * *", null, { tz: TZ });
  // Ruhezeiten (ADR 0029): zurückgehaltene Hinweise nach der Ruhezeit als Sammel-Hinweis.
  await boss.createQueue(QUEUES.quietRelease, {
    policy: "singleton",
    retryLimit: RETRY_LIMIT,
    retryDelay: 60,
  });
  await boss.schedule(QUEUES.quietRelease, "*/15 * * * *", null, { tz: TZ });
  // Erinnerungen „Erinnere mich in …“: fällige alle 5 min zustellen.
  await boss.createQueue(QUEUES.reminders, { policy: "singleton", retryLimit: RETRY_LIMIT, retryDelay: 60 });
  await boss.schedule(QUEUES.reminders, "*/5 * * * *", null, { tz: TZ });

  await work(QUEUES.licenseCheck, async () => {
    const summary = await runLicenseCheckTick({
      jobs: jobsDb(),
      storage: fileStorage(),
      mailer: mailer(env),
      push: webPushSender(),
      appUrl: env.APP_URL,
    });
    // Nur Anzahlen, keine Personen.
    console.info(
      `Jobs: Führerscheinkontrolle – ${summary.tenants} Betrieb(e), ${summary.created} neu, ${summary.pushed} Push, ${summary.mails} E-Mail(s), ${summary.photosDeleted} Foto(s), ${summary.resultsDeleted} alte Nachweis(e) gelöscht`,
    );
  });
  await work(QUEUES.cleanup, async () => {
    const summary = await runCleanup(jobsDb());
    console.info(
      `Jobs: Aufräumen – ${summary.tenants} Betrieb(e), ${summary.sessions} Sitzung(en), ${summary.invitations} Einladung(en), ${summary.pushSubscriptions} Push-Abo(s), ${summary.auditEntries} Audit-Eintrag/Einträge gelöscht`,
    );
  });
  await work(QUEUES.winworkerApply, async (outcome) => {
    const deps = { jobs: jobsDb(), push: webPushSender() };
    const summary = await runWinworkerApply(deps.jobs, {
      onPlanChanged: async (tenantId, employeeIds) => {
        const pushed = await notifyPlanChanged(deps, tenantId, employeeIds);
        // Nur Anzahlen, keine Personen.
        console.info(`Jobs: Einsatzplan – ${employeeIds.length} Einteilung(en) geändert, ${pushed} Push`);
      },
    });
    // Teilfehler: Der Job wiederholt nicht (andere Betriebe sind übernommen), deshalb eigener Alarm.
    outcome.failedTenants = summary.failedTenants;
    const notices = await runImportNotices(deps);
    if (notices.held > 0)
      console.info(`Jobs: WinWorker-Import – ${notices.held} zurückgehalten, ${notices.pushed} Push`);
    if (summary.runs === 0 && summary.invalid === 0 && summary.failed.length === 0) return;
    console.info(
      `Jobs: WinWorker-Übernahme – ${summary.runs} Stand/Stände, ${summary.changed} geändert, ${summary.deactivated} Baustelle(n) inaktiv, ${summary.deleted} Kunde(n) gelöscht, ${summary.invalid} ungültig`,
    );
    // Nur Fehlerarten, keine Betriebe oder Inhalte.
    if (summary.failed.length > 0) {
      console.error(
        `Jobs: WinWorker-Übernahme – ${summary.failed.length} fehlgeschlagen (${summary.failed.join(", ")})`,
      );
    }
  });
  await work(QUEUES.reports, async () => {
    const summary = await runReportsTick({ jobs: jobsDb(), storage: fileStorage(), push: webPushSender() });
    if (
      summary.notified === 0 &&
      summary.doneNotified === 0 &&
      summary.progressNotified === 0 &&
      summary.staleNotified === 0 &&
      summary.deleted === 0 &&
      summary.photosDeleted === 0
    )
      return;
    // Nur Anzahlen, keine Personen oder Inhalte.
    console.info(
      `Jobs: Meldungen – ${summary.tenants} Betrieb(e), ${summary.notified} neu, ${summary.doneNotified} erledigt gemeldet, ${summary.progressNotified} in Arbeit gemeldet, ${summary.staleNotified} lange offen, ${summary.pushed} Push, ${summary.deleted} gelöscht, ${summary.photosDeleted} Foto(s) gelöscht`,
    );
  });
  await work(QUEUES.reminders, async () => {
    const summary = await runRemindersTick({ jobs: jobsDb(), push: webPushSender() });
    if (summary.due === 0 && summary.dropped === 0) return;
    // Nur Anzahlen, keine Personen oder Inhalte.
    console.info(
      `Jobs: Erinnerungen – ${summary.tenants} Betrieb(e), ${summary.due} fällig, ${summary.pushed} Push, ${summary.dropped} ohne Push gelöscht`,
    );
  });
  await work(QUEUES.announcements, async () => {
    const summary = await runAnnouncementsTick({
      jobs: jobsDb(),
      storage: fileStorage(),
      push: webPushSender(),
    });
    if (summary.notified === 0 && summary.deleted === 0 && summary.filesDeleted === 0) return;
    // Nur Anzahlen, keine Personen oder Inhalte.
    console.info(
      `Jobs: Aushänge – ${summary.tenants} Betrieb(e), ${summary.notified} neu, ${summary.pushed} Push, ${summary.deleted} abgelaufen gelöscht, ${summary.filesDeleted} Bilddatei(en) gelöscht`,
    );
  });
  await work(QUEUES.training, async () => {
    const summary = await runTrainingTick({ jobs: jobsDb(), storage: fileStorage(), push: webPushSender() });
    if (summary.notified + summary.officeNotified + summary.deleted + summary.packagesDeleted === 0) return;
    // Nur Anzahlen, keine Personen oder Inhalte.
    console.info(
      `Jobs: Unterweisungen – ${summary.tenants} Betrieb(e), ${summary.notified} Hinweis(e), ${summary.officeNotified} an das Büro, ${summary.pushed} Push, ${summary.deleted} nach Frist gelöscht, ${summary.packagesDeleted} Lernpaket(e) gelöscht`,
    );
  });
  await work(QUEUES.quietRelease, async () => {
    const summary = await runQuietRelease({ jobs: jobsDb(), push: webPushSender() });
    if (summary.released === 0) return;
    // Nur Anzahlen, keine Personen.
    console.info(
      `Jobs: Ruhezeiten – ${summary.tenants} Betrieb(e), ${summary.released} Person(en) freigegeben, ${summary.pushed} Push`,
    );
  });
  console.info("Jobs: gestartet");
  return boss;
}

/** Startet die Jobs einmal pro Prozess, wenn `JOBS_ENABLED` (Standard: nur Produktion). */
export function startJobsIfEnabled(): Promise<PgBoss | null> {
  globalForJobs.__malerhubJobs ??= serverEnv().JOBS_ENABLED
    ? start().catch((error) => {
        console.error(`Jobs: Start fehlgeschlagen (${errorName(error)})`);
        globalForJobs.__malerhubJobs = undefined;
        return null;
      })
    : Promise.resolve(null);
  return globalForJobs.__malerhubJobs;
}

async function trigger(send: (boss: PgBoss) => Promise<unknown>): Promise<void> {
  const boss = await globalForJobs.__malerhubJobs;
  if (!boss) return;
  try {
    await send(boss);
  } catch (error) {
    console.warn(`Jobs: Anstoßen fehlgeschlagen (${errorName(error)})`);
  }
}

/** Führerschein-Lauf sofort anstoßen (z. B. Fahrer eingetragen, Fotos eingereicht). Ohne Jobs: nichts. */
export function triggerLicenseCheckRun(): Promise<void> {
  // Mehrfaches Anstoßen innerhalb einer Minute ergibt einen Lauf und höchstens einen Folgelauf (nichts geht verloren).
  return trigger((boss) => boss.sendDebounced(QUEUES.licenseCheck, {}, null, 60));
}

/**
 * WinWorker-Übernahme anstoßen (neuer vollständiger Stand oder freigegebener Lauf). Ohne Jobs: nichts.
 * Kein Drosseln: Die Queue-Regel „stately“ lässt nur einen wartenden Job zu, ein Anstoßen während eines
 * laufenden Jobs geht also nie verloren.
 */
export function triggerWinworkerApply(): Promise<void> {
  return trigger((boss) => boss.send(QUEUES.winworkerApply, {}));
}

/** Meldungen-Lauf anstoßen (neue Meldung: Büro benachrichtigen). Ohne Jobs: nichts. */
export function triggerReportsRun(): Promise<void> {
  return trigger((boss) => boss.send(QUEUES.reports, {}));
}

/** Aushänge-Lauf anstoßen (neuer Aushang: alle benachrichtigen). Ohne Jobs: nichts. */
export function triggerAnnouncementsRun(): Promise<void> {
  return trigger((boss) => boss.send(QUEUES.announcements, {}));
}

/** Unterweisungen-Lauf anstoßen (Zuweisung, Antwort, aussortiertes Paket). Ohne Jobs: nichts. */
export function triggerTrainingRun(): Promise<void> {
  return trigger((boss) => boss.send(QUEUES.training, {}));
}

const QUEUE_NAMES: readonly string[] = Object.values(QUEUES);

/** Name einer Warteschlange dieser App (alles andere lehnen Übersicht und Anstoßen ab). */
export const isAppQueue = (name: string): boolean => QUEUE_NAMES.includes(name);

/**
 * Stand der Warteschlangen für die Provider-Übersicht (ADR 0033): Anzahlen, Zeitplan, letzter
 * geplanter Lauf. Liest über die Verbindung von pg-boss (Rolle `job_queue`, keine App-Tabellen).
 */
export async function jobsOverview(): Promise<JobsOverview> {
  if (!serverEnv().JOBS_ENABLED) return { state: "disabled" };
  const boss = await globalForJobs.__malerhubJobs;
  if (!boss) return { state: "unavailable" };
  try {
    const [queues, schedules] = await Promise.all([boss.getQueues([...QUEUE_NAMES]), boss.getSchedules()]);
    const lastJobs = await Promise.all(
      schedules
        .filter((s) => s.lastJobId && isAppQueue(s.name))
        .map(async (s) => (await boss.findJobs(s.name, { id: s.lastJobId ?? "" }))[0]),
    );
    return {
      state: "ok",
      queues: toQueueInfos(
        QUEUE_NAMES,
        queues,
        schedules,
        lastJobs.filter((j) => j !== undefined),
      ),
    };
  } catch (error) {
    console.warn(`Jobs: Übersicht fehlgeschlagen (${errorName(error)})`);
    return { state: "unavailable" };
  }
}

/**
 * Lauf einer Warteschlange sofort anstoßen (Provider-Oberfläche). Handler sind idempotent;
 * die Regeln der Queue (singleton/stately) verhindern doppelte Läufe. `false` ohne Jobs.
 */
export async function runQueueNow(name: string): Promise<boolean> {
  if (!isAppQueue(name)) return false;
  const boss = await globalForJobs.__malerhubJobs;
  if (!boss) return false;
  try {
    await boss.send(name, {});
    console.info(`Jobs: ${name} von Provider angestoßen`);
    return true;
  } catch (error) {
    console.warn(`Jobs: Anstoßen fehlgeschlagen (${errorName(error)})`);
    return false;
  }
}
