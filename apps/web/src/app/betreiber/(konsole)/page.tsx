import { CalendarClock, Inbox, type LucideIcon, RefreshCw, Workflow } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { requireOperator } from "@/server/operator";
import { type Health, latestPerEntity, queueHealth, syncRunHealth } from "@/server/operator-health";
import { loadOperatorOverview } from "@/server/operator-overview";
import { JobsTable, JobsUnavailable, type SyncRow, SyncRunsTable, SystemList } from "../operator-sections";
import { formatAgo, formatStand, OperatorPage, Panel, StatusBadge } from "../operator-ui";
import { OperatorRefresh } from "../refresh";

export const metadata: Metadata = { title: "Übersicht – MalerHub Betreiber" };

const RECENT_SYNC_ROWS = 8;

function Tile({
  title,
  icon: Icon,
  value,
  detail,
  status,
  href,
  wide = false,
}: {
  title: string;
  icon: LucideIcon;
  value: string;
  detail: string;
  status?: { health: Health; label: string };
  href: string;
  wide?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex flex-col gap-2 rounded-xl border-2 border-line bg-surface p-4 hover:bg-surface-2",
        "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent",
        wide && "@5xl:col-span-2",
      )}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-lg font-semibold">
          <Icon aria-hidden="true" className="size-5 text-muted" strokeWidth={2} />
          {title}
        </span>
        {status && <StatusBadge health={status.health}>{status.label}</StatusBadge>}
      </span>
      <span className="text-3xl font-bold tabular-nums">{value}</span>
      <span className="text-base text-muted">{detail}</span>
    </Link>
  );
}

export default async function OperatorOverviewPage() {
  const operator = await requireOperator();
  const overview = await loadOperatorOverview(operator);
  const { jobs, tenants, problems, generatedAt: now } = overview;

  const queues = jobs.state === "ok" ? jobs.queues : [];
  const failedQueues = queues.filter((q) => queueHealth(q).health === "error").length;
  const open = queues.reduce((n, q) => n + q.ready + q.deferred, 0);
  const deferred = queues.reduce((n, q) => n + q.deferred, 0);
  const active = queues.reduce((n, q) => n + q.active, 0);
  const scheduled = queues.filter((q) => q.cron).length;
  const lastScheduled = queues
    .map((q) => q.lastRun?.createdOn)
    .filter((d): d is Date => d !== undefined)
    .sort((a, b) => b.getTime() - a.getTime())[0];

  const activeTenants = tenants.filter((t) => t.status === "active");
  const latestRuns: SyncRow[] = activeTenants.flatMap((t) =>
    latestPerEntity(t.runs).map((r) => ({ ...r, tenantName: t.name })),
  );
  const syncAttention = latestRuns.filter((r) => {
    const h = syncRunHealth(r, now).health;
    return h === "error" || h === "warning";
  }).length;
  const newestSync = latestRuns.map((r) => r.createdAt).sort((a, b) => b.getTime() - a.getTime())[0];
  const recentRuns = [...latestRuns]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, RECENT_SYNC_ROWS);
  const keyChecks = overview.system.filter((c) =>
    ["database", "storage", "jobs", "mail", "push"].includes(c.key),
  );

  return (
    <OperatorPage title="Übersicht" description={formatStand(now)} actions={<OperatorRefresh />}>
      {problems.length > 0 ? (
        <Notice tone={problems.some((p) => p.tone === "error") ? "error" : "warning"}>
          <h2 className="text-xl font-bold">
            {problems.length === 1 ? "1 Punkt braucht" : `${problems.length} Punkte brauchen`} Aufmerksamkeit
          </h2>
          <ul className="mt-2 flex flex-col gap-1">
            {problems.map((p) => (
              <li key={p.text} className="flex flex-wrap items-center justify-between gap-x-4">
                <span>
                  <span className="sr-only">{p.tone === "error" ? "Fehler: " : "Warnung: "}</span>
                  {p.text}
                </span>
                <Link
                  href={p.href}
                  className="flex min-h-12 items-center font-semibold text-accent underline underline-offset-4"
                >
                  Ansehen<span className="sr-only">: {p.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Notice>
      ) : (
        <Notice tone="success">Alles in Ordnung. Jobs, Sync und System melden keine Probleme.</Notice>
      )}

      {/* Nach Platz im Inhalt, nicht nach Fensterbreite: Die Seitenleiste nimmt bei 1024 px viel weg. */}
      <div className="@container">
        <div className="grid gap-4 sm:grid-cols-2 @5xl:grid-cols-5">
          <Tile
            wide
            title="Jobs"
            icon={Workflow}
            href="/betreiber/jobs"
            value={jobs.state === "ok" ? `${failedQueues} fehlgeschlagen` : "nicht verfügbar"}
            detail={
              jobs.state === "ok"
                ? `${queues.length} Jobs · ${active} laufen gerade`
                : "siehe Jobs und Zeitpläne"
            }
            status={
              jobs.state !== "ok"
                ? {
                    health: jobs.state === "disabled" ? "off" : "error",
                    label: jobs.state === "disabled" ? "Aus" : "Fehler",
                  }
                : failedQueues > 0
                  ? { health: "error", label: "Fehler" }
                  : { health: "ok", label: "Läuft" }
            }
          />
          <Tile
            title="Zeitpläne"
            icon={CalendarClock}
            href="/betreiber/jobs"
            value={`${scheduled} aktiv`}
            detail={`letzter geplanter Lauf ${formatAgo(lastScheduled ?? null, now)}`}
          />
          <Tile
            title="Sync"
            icon={RefreshCw}
            href="/betreiber/sync"
            value={syncAttention > 0 ? `${syncAttention} prüfen` : "in Ordnung"}
            detail={`letzter Empfang ${formatAgo(newestSync ?? null, now)}`}
            status={syncAttention > 0 ? { health: "warning", label: "Prüfen" } : undefined}
          />
          <Tile
            title="Warteschlangen"
            icon={Inbox}
            href="/betreiber/jobs#warteschlangen"
            value={`${open} offen`}
            detail={`${open - deferred} bereit · ${deferred} später (z. B. Wiederholung)`}
          />
        </div>
      </div>

      <Panel title="Jobs nach Warteschlange">
        {jobs.state === "ok" ? <JobsTable queues={queues} now={now} /> : <JobsUnavailable jobs={jobs} />}
      </Panel>
      <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
        <Panel
          title="Letzte Sync-Läufe"
          aside={
            <Link href="/betreiber/sync" className="flex min-h-12 items-center font-semibold text-accent">
              Alle ansehen
            </Link>
          }
        >
          <SyncRunsTable runs={recentRuns} now={now} label="Letzte Sync-Läufe" showTenant compact />
        </Panel>
        <Panel
          title="System"
          aside={
            <Link href="/betreiber/system" className="flex min-h-12 items-center font-semibold text-accent">
              Details
            </Link>
          }
        >
          <SystemList checks={keyChecks} />
        </Panel>
      </div>
    </OperatorPage>
  );
}
