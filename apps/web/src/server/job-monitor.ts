import { errorName } from "@/lib/error-name";

/**
 * Überwachung der Hintergrund-Jobs (Aufgabe A6, docs/operations.md):
 * - nach jedem erfolgreichen Lauf ein Ping an den Push-Monitor des Jobs (Uptime Kuma, Healthchecks),
 *   bleibt er aus, alarmiert der Monitor;
 * - scheitert der letzte Versuch eines Jobs (auch durch Zeitüberschreitung) oder scheitern einzelne
 *   Betriebe in einem sonst erfolgreichen Lauf, eine Meldung an `ALERT_WEBHOOK_URL` (wie der Backup-Alarm).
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

/** Anlass eines Alarms. Bewusst nur feste Texte und Anzahlen: nie Namen, IDs oder Fehlertexte. */
export type JobProblem =
  | { kind: "failed" }
  | { kind: "timeout" }
  /** Lauf erfolgreich, aber für einzelne Betriebe gescheitert. */
  | { kind: "partial"; tenants: number };

export interface JobMonitor {
  ping(job: string): Promise<void>;
  alert(job: string, problem?: JobProblem): Promise<void>;
}

/** Was ein Job-Lauf dem Monitor zurückmelden kann (der Lauf trägt es in das übergebene Objekt ein). */
export interface JobOutcome {
  /** Anzahl der Betriebe, für die der Lauf gescheitert ist (der Job selbst gilt als erfolgreich). */
  failedTenants?: number;
}

/** Ein Job-Lauf; trägt er nichts ein, gilt er als vollständig erfolgreich. */
export type JobRun = (outcome: JobOutcome) => Promise<void>;

/** Die genutzten Felder eines pg-boss-Jobs (`work` mit `includeMetadata: true`). */
export interface MonitoredJobInfo {
  retryCount: number;
  retryLimit: number;
  /** Bricht pg-boss ab, wenn der Handler `expireInSeconds` überschreitet (oder beim Herunterfahren). */
  signal: AbortSignal;
}

const DEFAULT_TIMEOUT_MS = 10_000;

function describeProblem(problem: JobProblem): string {
  switch (problem.kind) {
    case "failed":
      return "fehlgeschlagen";
    case "timeout":
      return "fehlgeschlagen, Zeitüberschreitung";
    case "partial":
      return `für ${problem.tenants} Betrieb(e) fehlgeschlagen`;
  }
}

export function createJobMonitor(config: JobMonitorConfig): JobMonitor {
  const doFetch = config.fetch ?? fetch;
  const now = config.now ?? (() => new Date());
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function call(kind: string, job: string, url: string, init: RequestInit): Promise<void> {
    try {
      const response = await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) console.warn(`Jobs: ${kind} für ${job} abgelehnt (HTTP ${response.status})`);
      // Body verwerfen, sonst hält er die Verbindung offen, bis der Garbage Collector ihn findet.
      try {
        await response.body?.cancel();
      } catch {
        // Ohne Bedeutung für Ping oder Alarm.
      }
    } catch (error) {
      console.warn(`Jobs: ${kind} für ${job} fehlgeschlagen (${errorName(error)})`);
    }
  }

  return {
    async ping(job) {
      const url = config.pingUrls?.[job];
      if (url) await call("Ping", job, url, { method: "GET" });
    },
    async alert(job, problem = { kind: "failed" }) {
      if (!config.alertUrl) return;
      // Gleiches Format wie infra/scripts/alert.sh: Klartext per POST, nur Job-Name, Anlass und Zeitpunkt.
      const message = `MalerHub: Job ${job} ${describeProblem(problem)} (${now().toISOString()}). Details: docker compose logs web`;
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
 * Versuche wiederholt pg-boss ohnehin), und Alarm bei Teilfehlern. Versuch und Limit stammen aus den
 * Job-Metadaten von pg-boss. Der Fehler wird weitergereicht, damit pg-boss ihn verbucht.
 *
 * Zeitüberschreitung: Läuft der Handler länger als `expireInSeconds`, verbucht pg-boss den Versuch als
 * gescheitert und bricht `job.signal` ab, wartet aber nicht auf den Handler. Endet er später normal,
 * darf es keinen Ping geben, sonst sähe der Monitor einen gesunden Job.
 */
export function monitoredJob(
  monitor: JobMonitor,
  job: string,
  run: JobRun,
): (jobs: ReadonlyArray<MonitoredJobInfo>) => Promise<void> {
  return async (jobs) => {
    const attempt = Math.max(0, ...jobs.map((j) => j.retryCount)) + 1;
    const attempts = Math.max(0, ...jobs.map((j) => j.retryLimit)) + 1;
    const isLast = jobs.some((j) => j.retryCount >= j.retryLimit);
    const aborted = () => jobs.some((j) => j.signal.aborted);

    const outcome: JobOutcome = {};
    try {
      await run(outcome);
    } catch (error) {
      // Nur die Fehlerart: Meldungen können Werte und damit Personendaten enthalten.
      console.error(`Jobs: ${job} fehlgeschlagen (Versuch ${attempt} von ${attempts}, ${errorName(error)})`);
      if (isLast) await monitor.alert(job, { kind: aborted() ? "timeout" : "failed" });
      throw error;
    }
    if (aborted()) {
      console.error(`Jobs: ${job} abgebrochen (Versuch ${attempt} von ${attempts}, Zeitüberschreitung)`);
      if (isLast) await monitor.alert(job, { kind: "timeout" });
      return;
    }
    await monitor.ping(job);
    const failedTenants = outcome.failedTenants ?? 0;
    if (failedTenants > 0) await monitor.alert(job, { kind: "partial", tenants: failedTenants });
  };
}

/** Konfigurierte Ping-Namen ohne passenden Job (Tippfehler). Nur Namen, nie URLs. */
export function unknownPingJobs(
  pingUrls: Readonly<Record<string, string>>,
  jobs: readonly string[],
): string[] {
  return Object.keys(pingUrls).filter((name) => !jobs.includes(name));
}
