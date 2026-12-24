import { DataTable, RowTh, Td, Th } from "@/components/data-table";
import { EmptyState, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  describeCron,
  entityLabel,
  type JobsOverview,
  type QueueInfo,
  queueHealth,
  type SyncRunInfo,
  type SystemCheck,
  syncRunHealth,
} from "@/server/operator-health";
import { runQueueNowAction } from "./actions";
import { formatAgo, formatNumber, formatTime, StatusBadge } from "./operator-ui";
import { RunNowButton } from "./run-now";

/*
 * Abschnitte der Betreiber-Konsole (ADR 0033), auf Übersicht und Unterseiten gleich.
 * Tabellen am Rechner (`DataTable`, ab 1280 px), darunter Karten.
 */

const QUEUE_LABELS: Record<string, string> = {
  "license-check-tick": "Führerscheinkontrolle",
  "cleanup-daily": "Aufräumen und Löschfristen",
  "winworker-apply": "WinWorker-Übernahme",
  "reports-tick": "Meldungen",
  "announcements-tick": "Aushänge",
  "training-tick": "Unterweisungen",
  "quiet-hours-release": "Ruhezeiten freigeben",
  "reminders-tick": "Erinnerungen",
};

const RUN_STATES: Record<string, string> = {
  created: "wartet",
  retry: "wird wiederholt",
  active: "läuft",
  completed: "erfolgreich",
  cancelled: "abgebrochen",
  failed: "fehlgeschlagen",
};

function QueueName({ name }: { name: string }) {
  return (
    <span className="flex flex-col">
      <span className="font-semibold">{QUEUE_LABELS[name] ?? name}</span>
      <code className="text-sm font-normal text-muted">{name}</code>
    </span>
  );
}

function LastRun({ queue, now }: { queue: QueueInfo; now: Date }) {
  const run = queue.lastRun;
  if (!run) return <span className="text-muted">noch keiner</span>;
  return (
    <span>
      {formatTime(run.completedOn ?? run.startedOn ?? run.createdOn, now)} ·{" "}
      {RUN_STATES[run.state] ?? run.state}
      {run.retryCount > 0 && ` (Versuch ${run.retryCount + 1})`}
    </span>
  );
}

const waiting = (q: QueueInfo) => q.ready + q.deferred;

/** Hinweis statt Tabelle, wenn die Warteschlange nicht gelesen werden kann. */
export function JobsUnavailable({ jobs }: { jobs: Exclude<JobsOverview, { state: "ok" }> }) {
  return jobs.state === "disabled" ? (
    <Notice tone="info">
      Hintergrund-Jobs sind auf diesem Server aus (<code>JOBS_ENABLED</code>). In Produktion laufen sie immer.
    </Notice>
  ) : (
    <Notice tone="error">
      Die Warteschlange ist gerade nicht erreichbar. Details stehen im Server-Protokoll (
      <code>docker compose logs web</code>).
    </Notice>
  );
}

export function JobsTable({
  queues,
  now,
  withActions = false,
}: {
  queues: readonly QueueInfo[];
  now: Date;
  withActions?: boolean;
}) {
  return (
    <>
      <DataTable label="Jobs und Zeitpläne">
        <thead>
          <tr>
            <Th unsortable="feste Reihenfolge wie im Code">Job</Th>
            <Th unsortable="feste Reihenfolge">Zeitplan</Th>
            <Th unsortable="feste Reihenfolge" className="text-right">
              Offen
            </Th>
            <Th unsortable="feste Reihenfolge" className="text-right">
              Fehler
            </Th>
            <Th unsortable="feste Reihenfolge">Letzter Lauf</Th>
            <Th unsortable="feste Reihenfolge">Status</Th>
            {withActions && <Th unsortable="Aktionsspalte">Aktion</Th>}
          </tr>
        </thead>
        <tbody>
          {queues.map((q) => {
            const { health, label } = queueHealth(q);
            return (
              <tr key={q.name}>
                <RowTh>
                  <QueueName name={q.name} />
                </RowTh>
                {/* „Läuft“ zeigt der Status; eine eigene Spalte passt bei 1280 px nicht mehr. */}
                <Td className="whitespace-nowrap">{describeCron(q.cron)}</Td>
                <Td className="text-right tabular-nums">{waiting(q)}</Td>
                <Td className="text-right tabular-nums">{q.failed}</Td>
                <Td>
                  <LastRun queue={q} now={now} />
                </Td>
                <Td>
                  <StatusBadge health={health}>{label}</StatusBadge>
                </Td>
                {withActions && (
                  <Td>
                    <RunNowButton action={runQueueNowAction.bind(null, q.name)} queue={q.name} />
                  </Td>
                )}
              </tr>
            );
          })}
        </tbody>
      </DataTable>
      <ul className="flex flex-col gap-3 xl:hidden">
        {queues.map((q) => {
          const { health, label } = queueHealth(q);
          return (
            <li key={q.name} className="flex flex-col gap-2 rounded-xl border-2 border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <QueueName name={q.name} />
                <StatusBadge health={health}>{label}</StatusBadge>
              </div>
              <p className="text-base text-muted">
                {describeCron(q.cron)} · {waiting(q)} offen · {q.active} läuft · {q.failed} Fehler
              </p>
              <p className="text-base">
                Letzter Lauf: <LastRun queue={q} now={now} />
              </p>
              {withActions && <RunNowButton action={runQueueNowAction.bind(null, q.name)} queue={q.name} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export interface SyncRow extends SyncRunInfo {
  tenantName?: string;
}

export function SyncRunsTable({
  runs,
  now,
  label,
  showTenant = false,
  compact = false,
}: {
  runs: readonly SyncRow[];
  now: Date;
  label: string;
  showTenant?: boolean;
  /** Nur die Liste, auch am Rechner (schmale Spalte der Übersicht). */
  compact?: boolean;
}) {
  if (runs.length === 0) {
    return (
      <EmptyState title="Noch keine Sync-Läufe">
        Läufe erscheinen, sobald der Sync-Dienst im Büro mit einem Import-Schlüssel Daten sendet.
      </EmptyState>
    );
  }
  return (
    <>
      {!compact && (
        <DataTable label={label}>
          <thead>
            <tr>
              {showTenant && <Th unsortable="neueste zuerst">Betrieb</Th>}
              <Th unsortable="neueste zuerst">Daten</Th>
              <Th unsortable="neueste zuerst" className="text-right">
                Zeilen
              </Th>
              <Th unsortable="neueste zuerst">Status</Th>
              <Th unsortable="neueste zuerst">Empfangen</Th>
              <Th unsortable="neueste zuerst">Übernommen</Th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => {
              const { health, label: status } = syncRunHealth(r, now);
              return (
                <tr key={r.id}>
                  {showTenant && <RowTh>{r.tenantName}</RowTh>}
                  {showTenant ? <Td>{entityLabel(r.entity)}</Td> : <RowTh>{entityLabel(r.entity)}</RowTh>}
                  <Td className="text-right tabular-nums">{formatNumber(r.rowCount)}</Td>
                  <Td>
                    <StatusBadge health={health}>{status}</StatusBadge>
                  </Td>
                  <Td className="whitespace-nowrap">{formatTime(r.createdAt, now)}</Td>
                  <Td className="whitespace-nowrap">{formatTime(r.appliedAt, now)}</Td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      )}
      <ul aria-label={label} className={cn("flex flex-col gap-3", !compact && "xl:hidden")}>
        {runs.map((r) => {
          const { health, label: status } = syncRunHealth(r, now);
          return (
            <li key={r.id} className="flex flex-col gap-1 rounded-xl border-2 border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="text-lg font-semibold">
                  {showTenant && `${r.tenantName}: `}
                  {entityLabel(r.entity)}
                </span>
                <StatusBadge health={health}>{status}</StatusBadge>
              </div>
              <p className="text-base text-muted">
                {formatNumber(r.rowCount)} Zeilen · empfangen {formatAgo(r.createdAt, now)}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function SystemList({ checks }: { checks: readonly SystemCheck[] }) {
  return (
    <dl className="flex flex-col">
      {checks.map((c) => (
        <div
          key={c.key}
          className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2 last:border-b-0"
        >
          <dt className="font-semibold">{c.label}</dt>
          <dd>
            <StatusBadge health={c.health}>{c.value}</StatusBadge>
          </dd>
        </div>
      ))}
    </dl>
  );
}
