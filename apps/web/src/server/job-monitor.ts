import { errorName } from "@/lib/error-name";

/**
 * Überwachung der Hintergrund-Jobs (Aufgabe A6, docs/operations.md):
 * - nach jedem erfolgreichen Lauf ein Ping an den Push-Monitor des Jobs (Uptime Kuma, Healthchecks),
 *   bleibt er aus, alarmiert der Monitor;
 * - scheitert der letzte Versuch eines Jobs, eine Meldung an `ALERT_WEBHOOK_URL` (wie der Backup-Alarm).
 * Ohne Konfiguration passiert nichts. Ping- und Alarmfehler lassen den Job nie scheitern.
 * Weder URLs (enthalten Tokens) noch Fehlertexte (können Inhalte enthalten) landen im Log oder im Alarm.
 */
export interface JobMonitorConfig {
  /** Push-URL je Job (Queue-Name → URL), aus `JOB_PING_URLS`. */
  pingUrls?: Readonly<Record<string, string>>;
  /** Aus `ALERT_WEBHOOK_URL`. */
  alertUrl?: string;
  fetch?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
}

export interface JobMonitor {
  ping(job: string): Promise<void>;
  alert(job: string): Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 10_000;

export function createJobMonitor(config: JobMonitorConfig): JobMonitor {
  const doFetch = config.fetch ?? fetch;
  const now = config.now ?? (() => new Date());
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function call(kind: string, job: string, url: string, init: RequestInit): Promise<void> {
    try {
      const response = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) console.warn(`Jobs: ${kind} für ${job} abgelehnt (HTTP ${response.status})`);
    } catch (error) {
      console.warn(`Jobs: ${kind} für ${job} fehlgeschlagen (${errorName(error)})`);
    }
  }

  return {
    async ping(job) {
      const url = config.pingUrls?.[job];
      if (url) await call("Ping", job, url, { method: "GET" });
    },
    async alert(job) {
      if (!config.alertUrl) return;
      // Gleiches Format wie infra/scripts/alert.sh: Klartext per POST, nur Job-Name und Zeitpunkt.
      const message = `MalerHub: Job ${job} fehlgeschlagen (${now().toISOString()}). Details: docker compose logs web`;
      await call("Alarm", job, config.alertUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain; charset=utf-8" },
        body: message,
      });
    },
  };
}

/**
 * Umhüllt einen Job-Handler: Ping nach Erfolg, Alarm, wenn der letzte Versuch scheitert (frühere
 * Versuche wiederholt pg-boss ohnehin). Der Fehler wird weitergereicht, damit pg-boss ihn verbucht.
 */
export function monitoredJob(
  monitor: JobMonitor,
  job: string,
  retryLimit: number,
  run: () => Promise<void>,
): (jobs: ReadonlyArray<{ retryCount: number }>) => Promise<void> {
  return async (jobs) => {
    try {
      await run();
    } catch (error) {
      const attempt = Math.max(0, ...jobs.map((j) => j.retryCount)) + 1;
      // Nur die Fehlerart: Meldungen können Werte und damit Personendaten enthalten.
      console.error(
        `Jobs: ${job} fehlgeschlagen (Versuch ${attempt} von ${retryLimit + 1}, ${errorName(error)})`,
      );
      if (attempt > retryLimit) await monitor.alert(job);
      throw error;
    }
    await monitor.ping(job);
  };
}

/** Konfigurierte Ping-Namen ohne passenden Job (Tippfehler). Nur Namen, nie URLs. */
export function unknownPingJobs(
  pingUrls: Readonly<Record<string, string>>,
  jobs: readonly string[],
): string[] {
  return Object.keys(pingUrls).filter((name) => !jobs.includes(name));
}
