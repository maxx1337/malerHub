import "server-only";
import { errorName } from "@/lib/error-name";
import { runLicenseCheckTick } from "@/modules/license-check/jobs";
import { runCleanup } from "./cleanup-job";
import { jobsDb, newJobQueue, type PgBoss } from "./db";
import { serverEnv } from "./env";
import { mailer } from "./mail";
import { webPushSender } from "./push";
import { fileStorage } from "./storage";
import { runWinworkerApply } from "./winworker-apply";

/**
 * Hintergrund-Jobs mit pg-boss (ADR 0019). Läuft im App-Prozess (gestartet aus `instrumentation.ts`),
 * pg-boss sorgt dafür, dass jeder geplante Lauf auch bei mehreren Instanzen nur einmal ausgeführt wird.
 * Handler sind reine, idempotente Funktionen (in Vitest direkt getestet).
 */
export const QUEUES = {
  licenseCheck: "license-check-tick",
  cleanup: "cleanup-daily",
  winworkerApply: "winworker-apply",
} as const;

const TZ = "Europe/Berlin";
const globalForJobs = globalThis as unknown as { __malerhubJobs?: Promise<PgBoss | null> };

async function start(): Promise<PgBoss> {
  const env = serverEnv();
  const boss = newJobQueue();
  // pg-Fehlermeldungen können Werte enthalten: nur die Art loggen.
  boss.on("error", (error) => console.error(`Jobs: Fehler (${errorName(error)})`));
  await boss.start();

  await boss.createQueue(QUEUES.licenseCheck, { policy: "singleton", retryLimit: 3, retryDelay: 60 });
  await boss.createQueue(QUEUES.cleanup, { policy: "singleton", retryLimit: 3, retryDelay: 300 });
  await boss.schedule(QUEUES.licenseCheck, "*/30 * * * *", null, { tz: TZ });
  await boss.createQueue(QUEUES.winworkerApply, { policy: "singleton", retryLimit: 3, retryDelay: 60 });
  await boss.schedule(QUEUES.cleanup, "15 3 * * *", null, { tz: TZ });
  // Sicherheitsnetz; normalerweise stößt die Import-API die Übernahme direkt an.
  await boss.schedule(QUEUES.winworkerApply, "*/15 * * * *", null, { tz: TZ });

  await boss.work(QUEUES.licenseCheck, async () => {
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
  await boss.work(QUEUES.cleanup, async () => {
    const summary = await runCleanup(jobsDb());
    console.info(
      `Jobs: Aufräumen – ${summary.tenants} Betrieb(e), ${summary.sessions} Sitzung(en), ${summary.invitations} Einladung(en), ${summary.pushSubscriptions} Push-Abo(s) gelöscht`,
    );
  });
  await boss.work(QUEUES.winworkerApply, async () => {
    const summary = await runWinworkerApply(jobsDb());
    if (summary.runs === 0 && summary.invalid === 0) return;
    console.info(
      `Jobs: WinWorker-Übernahme – ${summary.runs} Stand/Stände, ${summary.changed} geändert, ${summary.deactivated} inaktiv gesetzt, ${summary.invalid} ungültig`,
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

async function trigger(queue: string, throttleSeconds: number): Promise<void> {
  const boss = await globalForJobs.__malerhubJobs;
  if (!boss) return;
  try {
    // Mehrfaches Anstoßen innerhalb des Zeitfensters ergibt einen Lauf.
    await boss.sendThrottled(queue, {}, null, throttleSeconds);
  } catch (error) {
    console.warn(`Jobs: Anstoßen fehlgeschlagen (${errorName(error)})`);
  }
}

/** Führerschein-Lauf sofort anstoßen (z. B. nach dem Eintragen eines Fahrers). Ohne Jobs: nichts. */
export function triggerLicenseCheckRun(): Promise<void> {
  return trigger(QUEUES.licenseCheck, 60);
}

/** WinWorker-Übernahme anstoßen (neuer vollständiger Stand oder freigegebener Lauf). Ohne Jobs: nichts. */
export function triggerWinworkerApply(): Promise<void> {
  return trigger(QUEUES.winworkerApply, 10);
}
