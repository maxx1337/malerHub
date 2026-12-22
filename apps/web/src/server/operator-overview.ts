import "server-only";
import { errorName } from "@/lib/error-name";
import { serverEnv } from "./env";
import { jobsOverview, QUEUES } from "./jobs";
import type { CurrentOperator } from "./operator";
import {
  collectProblems,
  configChecks,
  type JobsOverview,
  type Problem,
  type SystemCheck,
  type TenantSync,
} from "./operator-health";
import { fileStorage } from "./storage";

/*
 * Betreiber-Übersicht (ADR 0033): Stand von Jobs, Sync-Läufen und System. Nur für angemeldete
 * Betreiber (`CurrentOperator` kommt aus `requireOperator()`); Betriebsdaten über `operator.db`
 * (Rolle operator_service, je Betrieb), Jobs über pg-boss. Keine Inhalte, keine Personen.
 */

const RUNS_PER_TENANT = 30;
const PROBE_TIMEOUT_MS = 5_000;
const SLOW_DB_MS = 500;

export interface OperatorOverview {
  generatedAt: Date;
  jobs: JobsOverview;
  tenants: TenantSync[];
  system: SystemCheck[];
  problems: Problem[];
  build: { id: string; node: string; uptimeSeconds: number; environment: string };
}

async function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Zeitüberschreitung")), PROBE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function databaseCheck(operator: CurrentOperator): Promise<SystemCheck> {
  const started = performance.now();
  try {
    await withTimeout(operator.db.self(operator.id));
    const ms = Math.round(performance.now() - started);
    return {
      key: "database",
      label: "Datenbank",
      health: ms > SLOW_DB_MS ? "warning" : "ok",
      value: `erreichbar, ${ms} ms`,
    };
  } catch (error) {
    console.warn(`Betreiber: Datenbank-Prüfung fehlgeschlagen (${errorName(error)})`);
    return { key: "database", label: "Datenbank", health: "error", value: "nicht erreichbar" };
  }
}

/** Liest eine Datei, die es nicht gibt: zeigt, ob der Speicher antwortet, ohne etwas zu schreiben. */
async function storageCheck(): Promise<SystemCheck> {
  try {
    await withTimeout(fileStorage().get("system/erreichbarkeit"));
    return { key: "storage", label: "Dateispeicher erreichbar", health: "ok", value: "ja" };
  } catch (error) {
    console.warn(`Betreiber: Speicher-Prüfung fehlgeschlagen (${errorName(error)})`);
    return { key: "storage", label: "Dateispeicher erreichbar", health: "error", value: "nicht erreichbar" };
  }
}

/** Sync-Läufe aller Betriebe (je Betrieb eine Abfrage mit gesetztem Betrieb, ADR 0021). */
export async function loadTenantSyncs(operator: CurrentOperator): Promise<TenantSync[]> {
  const tenants = await operator.db.listTenants(operator.id);
  return Promise.all(
    tenants.map(async (t) => ({
      slug: t.slug,
      name: t.name,
      status: t.status,
      runs: await operator.db.syncRuns(operator.id, t.id, RUNS_PER_TENANT),
    })),
  );
}

export async function loadSystemChecks(operator: CurrentOperator): Promise<SystemCheck[]> {
  const env = serverEnv();
  const [database, storage] = await Promise.all([databaseCheck(operator), storageCheck()]);
  const config = configChecks({
    production: env.NODE_ENV === "production",
    jobsEnabled: env.JOBS_ENABLED,
    storageDriver: env.STORAGE_DRIVER,
    mailTransport: env.MAIL_TRANSPORT,
    pushConfigured: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT),
    alertWebhook: Boolean(env.ALERT_WEBHOOK_URL),
    pingedJobs: Object.values(QUEUES).filter((q) => env.JOB_PING_URLS?.[q]).length,
    allJobs: Object.values(QUEUES).length,
    encryptionKey: Boolean(env.DATA_ENCRYPTION_KEY),
  });
  return [database, storage, ...config];
}

export async function loadOperatorOverview(operator: CurrentOperator): Promise<OperatorOverview> {
  const [jobs, tenants, system] = await Promise.all([
    jobsOverview(),
    loadTenantSyncs(operator),
    loadSystemChecks(operator),
  ]);
  const generatedAt = new Date();
  return {
    generatedAt,
    jobs,
    tenants,
    system,
    problems: collectProblems({ jobs, tenants, system, now: generatedAt }),
    build: {
      id: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev",
      node: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      environment: serverEnv().NODE_ENV,
    },
  };
}
