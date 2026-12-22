/**
 * Bewertung für die Betreiber-Übersicht (ADR 0033): reine Funktionen ohne Datenzugriff.
 * Alles hier bekommt nur Anzahlen, Zustände und Zeitpunkte, nie Inhalte oder Fehlertexte.
 */

/** `off`: bewusst nicht eingerichtet, kein Fehler. */
export type Health = "ok" | "running" | "warning" | "error" | "off";

/** Ein Lauf einer Warteschlange (aus pg-boss, ohne Nutzdaten und Ergebnis). */
export interface QueueRun {
  state: "created" | "retry" | "active" | "completed" | "cancelled" | "failed";
  createdOn: Date;
  startedOn: Date | null;
  completedOn: Date | null;
  retryCount: number;
}

export interface QueueInfo {
  name: string;
  /** Zeitplan (cron), `null` ohne Zeitplan. */
  cron: string | null;
  /** Wartet und darf sofort laufen. */
  ready: number;
  /** Wartet auf einen späteren Zeitpunkt (z. B. Wiederholung nach Fehler). */
  deferred: number;
  active: number;
  /** Fehlgeschlagene Läufe, die pg-boss noch aufbewahrt (rollierend, keine Gesamtzahl). */
  failed: number;
  /** Zuletzt vom Zeitplan angelegter Lauf; `null`, wenn keiner (mehr) bekannt ist. */
  lastRun: QueueRun | null;
}

/** Die genutzten Felder aus pg-boss (`getQueues`, `getSchedules`, `findJobs`). */
interface BossQueue {
  name: string;
  readyCount: number;
  deferredCount: number;
  activeCount: number;
  failedCount: number;
}
interface BossSchedule {
  name: string;
  cron: string;
  lastJobId: string | null;
}
interface BossJob {
  id: string;
  state: QueueRun["state"];
  createdOn: Date;
  startedOn: Date | null;
  completedOn: Date | null;
  retryCount: number;
}

/**
 * Warteschlangen der App in fester Reihenfolge. Übernimmt bewusst nur Anzahlen, Zustand und
 * Zeitpunkte: `data` und `output` (Fehlertexte) können Inhalte enthalten und bleiben draußen.
 */
export function toQueueInfos(
  names: readonly string[],
  queues: readonly BossQueue[],
  schedules: readonly BossSchedule[],
  lastJobs: readonly BossJob[],
): QueueInfo[] {
  return names.map((name) => {
    const q = queues.find((x) => x.name === name);
    const schedule = schedules.find((s) => s.name === name);
    const job = schedule?.lastJobId ? lastJobs.find((j) => j.id === schedule.lastJobId) : undefined;
    return {
      name,
      cron: schedule?.cron ?? null,
      ready: q?.readyCount ?? 0,
      deferred: q?.deferredCount ?? 0,
      active: q?.activeCount ?? 0,
      failed: q?.failedCount ?? 0,
      lastRun: job
        ? {
            state: job.state,
            createdOn: job.createdOn,
            startedOn: job.startedOn ?? null,
            completedOn: job.completedOn ?? null,
            retryCount: job.retryCount,
          }
        : null,
    };
  });
}

export type JobsOverview =
  { state: "disabled" } | { state: "unavailable" } | { state: "ok"; queues: QueueInfo[] };

export interface SyncRunInfo {
  id: string;
  entity: string;
  status: "receiving" | "complete" | "held";
  chunksTotal: number;
  chunksReceived: number;
  rowCount: number;
  createdAt: Date;
  completedAt: Date | null;
  appliedAt: Date | null;
}

export interface Problem {
  tone: "error" | "warning";
  text: string;
  href: string;
}

const MINUTE = 60_000;
/** Empfang eines Laufs dauert Sekunden; nach einer Stunde kommt nichts mehr. */
export const SYNC_INCOMPLETE_AFTER_MS = 60 * MINUTE;
/** Die Übernahme läuft spätestens alle 15 Minuten. */
export const SYNC_NOT_APPLIED_AFTER_MS = 30 * MINUTE;
/** Der Sync-Dienst sendet mindestens täglich; etwas Puffer für den nächtlichen Lauf. */
export const SYNC_SILENT_AFTER_MS = 26 * 60 * MINUTE;

const two = (n: number) => String(n).padStart(2, "0");

/** Zeitplan in einfacher Sprache; unbekannte Formen bleiben als cron-Ausdruck stehen. */
export function describeCron(cron: string | null): string {
  if (!cron) return "ohne Zeitplan";
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;
  const [min, hour, dom, mon, dow] = parts;
  if (dom !== "*" || mon !== "*" || dow !== "*") return cron;
  const every = /^\*\/(\d+)$/.exec(min ?? "");
  if (every && hour === "*") return `alle ${Number(every[1])} Min.`;
  if (min === "*" && hour === "*") return "jede Minute";
  if (/^\d+$/.test(min ?? "") && /^\d+$/.test(hour ?? "")) {
    return `täglich ${two(Number(hour))}:${two(Number(min))} Uhr`;
  }
  return cron;
}

export function queueHealth(queue: QueueInfo): { health: Health; label: string } {
  if (queue.lastRun?.state === "failed") return { health: "error", label: "Fehler" };
  if (queue.active > 0) return { health: "running", label: "Läuft" };
  if (queue.lastRun?.state === "retry") return { health: "warning", label: "Wiederholt" };
  if (queue.failed > 0) return { health: "warning", label: "Fehler zuletzt" };
  return { health: "ok", label: "OK" };
}

export function syncRunHealth(run: SyncRunInfo, now: Date): { health: Health; label: string } {
  const age = (d: Date) => now.getTime() - d.getTime();
  if (run.status === "held") return { health: "warning", label: "Zurückgehalten" };
  if (run.status === "receiving") {
    if (age(run.createdAt) > SYNC_INCOMPLETE_AFTER_MS) return { health: "error", label: "Unvollständig" };
    return { health: "running", label: `Empfängt ${run.chunksReceived} von ${run.chunksTotal}` };
  }
  if (run.appliedAt) return { health: "ok", label: "Übernommen" };
  if (age(run.completedAt ?? run.createdAt) > SYNC_NOT_APPLIED_AFTER_MS) {
    return { health: "error", label: "Nicht übernommen" };
  }
  return { health: "running", label: "Wartet auf Übernahme" };
}

/** Jeweils der neueste Lauf je Datenart (ältere sind abgelöst). Eingabe: neueste zuerst. */
export function latestPerEntity<T extends Pick<SyncRunInfo, "entity">>(runs: readonly T[]): T[] {
  const seen = new Set<string>();
  return runs.filter((r) => {
    if (seen.has(r.entity)) return false;
    seen.add(r.entity);
    return true;
  });
}

export interface TenantSync {
  slug: string;
  name: string;
  status: "active" | "suspended";
  /** Neueste zuerst. */
  runs: SyncRunInfo[];
}

export interface SystemCheck {
  key: string;
  label: string;
  health: Health;
  value: string;
}

/** Die geprüften Einstellungen, nur ob etwas gesetzt ist (Werte und URLs enthalten Geheimnisse). */
export interface ConfigFacts {
  production: boolean;
  jobsEnabled: boolean;
  storageDriver: "local" | "s3";
  mailTransport: "log" | "smtp";
  pushConfigured: boolean;
  alertWebhook: boolean;
  /** Jobs mit Push-Monitor (`JOB_PING_URLS`) von allen Jobs. */
  pingedJobs: number;
  allJobs: number;
  encryptionKey: boolean;
}

/**
 * Einstellungen, die für den Betrieb zählen. In Produktion ist fehlende Zustellung oder fehlender
 * Alarm eine Warnung; lokal ist das normal.
 */
export function configChecks(c: ConfigFacts): SystemCheck[] {
  const needed = (ok: boolean): Health => (ok ? "ok" : c.production ? "warning" : "off");
  return [
    {
      key: "jobs",
      label: "Hintergrund-Jobs",
      health: c.jobsEnabled ? "ok" : needed(false),
      value: c.jobsEnabled ? "an" : "aus (JOBS_ENABLED)",
    },
    {
      key: "storage-driver",
      label: "Speicherart",
      health: c.storageDriver === "s3" ? "ok" : needed(false),
      value: c.storageDriver === "s3" ? "Object Storage (S3)" : "lokaler Ordner",
    },
    {
      key: "mail",
      label: "Mailversand",
      health: needed(c.mailTransport === "smtp"),
      value: c.mailTransport === "smtp" ? "SMTP" : "nur Protokoll, keine Zustellung",
    },
    {
      key: "push",
      label: "Web Push",
      health: needed(c.pushConfigured),
      value: c.pushConfigured ? "eingerichtet" : "nicht eingerichtet (VAPID)",
    },
    {
      key: "alert",
      label: "Alarm bei Fehlern",
      health: needed(c.alertWebhook),
      value: c.alertWebhook ? "Webhook eingerichtet" : "kein Webhook (ALERT_WEBHOOK_URL)",
    },
    {
      key: "ping",
      label: "Push-Monitore der Jobs",
      health: c.pingedJobs > 0 ? "ok" : "off",
      value: `${c.pingedJobs} von ${c.allJobs} Jobs`,
    },
    {
      key: "encryption",
      label: "Schlüssel für Secrets",
      health: c.encryptionKey ? "ok" : "off",
      value: c.encryptionKey ? "gesetzt" : "fehlt, Microsoft-Anmeldung nicht möglich",
    },
  ];
}

const ENTITY_LABELS: Record<string, string> = {
  customers: "Kunden",
  sites: "Baustellen",
  employees: "Mitarbeitende",
  materials: "Material",
  assignments: "Einteilung",
  siteContacts: "Ansprechpartner",
  siteItems: "Positionen",
  siteMaterials: "Baustellen-Material",
};

export const entityLabel = (entity: string) => ENTITY_LABELS[entity] ?? entity;

/**
 * Alles, was Aufmerksamkeit braucht, Fehler zuerst. Texte nennen Job oder Betrieb, nie Personen
 * oder Inhalte.
 */
export function collectProblems(input: {
  jobs: JobsOverview;
  tenants: readonly TenantSync[];
  system: readonly SystemCheck[];
  now: Date;
}): Problem[] {
  const problems: Problem[] = [];
  const { jobs, now } = input;
  // Abgeschaltete Jobs meldet die Systemprüfung (in Produktion als Warnung).
  if (jobs.state === "unavailable") {
    problems.push({
      tone: "error",
      text: "Hintergrund-Jobs: Warteschlange nicht erreichbar",
      href: "/betreiber/jobs",
    });
  } else if (jobs.state === "ok") {
    for (const queue of jobs.queues) {
      const { health } = queueHealth(queue);
      if (health === "error") {
        problems.push({
          tone: "error",
          text: `Job ${queue.name}: letzter Lauf fehlgeschlagen`,
          href: "/betreiber/jobs",
        });
      } else if (health === "warning") {
        problems.push({
          tone: "warning",
          text: `Job ${queue.name}: Fehler in letzter Zeit`,
          href: "/betreiber/jobs",
        });
      }
    }
  }
  for (const tenant of input.tenants) {
    if (tenant.status !== "active" || tenant.runs.length === 0) continue;
    const href = `/betreiber/sync#${tenant.slug}`;
    for (const run of latestPerEntity(tenant.runs)) {
      const { health, label } = syncRunHealth(run, now);
      if (run.status === "held") {
        problems.push({
          tone: "warning",
          text: `Sync ${tenant.name}: ${entityLabel(run.entity)} zurückgehalten (deutlich weniger Zeilen, Admin des Betriebs prüft)`,
          href,
        });
      } else if (health === "error") {
        problems.push({
          tone: "error",
          text: `Sync ${tenant.name}: ${entityLabel(run.entity)} ${label.toLowerCase()}`,
          href,
        });
      }
    }
    const newest = tenant.runs[0];
    if (newest && now.getTime() - newest.createdAt.getTime() > SYNC_SILENT_AFTER_MS) {
      problems.push({
        tone: "warning",
        text: `Sync ${tenant.name}: seit über 24 Stunden nichts empfangen`,
        href,
      });
    }
  }
  for (const check of input.system) {
    if (check.health === "error" || check.health === "warning") {
      problems.push({
        tone: check.health,
        text: `${check.label}: ${check.value}`,
        href: "/betreiber/system",
      });
    }
  }
  return problems.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "error" ? -1 : 1));
}
