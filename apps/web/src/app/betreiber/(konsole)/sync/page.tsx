import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { requireOperator } from "@/server/operator";
import { latestPerEntity, syncRunHealth } from "@/server/operator-health";
import { loadTenantSyncs } from "@/server/operator-overview";
import { SyncRunsTable } from "../../operator-sections";
import { formatAgo, formatStand, OperatorPage, Panel, StatusBadge } from "../../operator-ui";
import { OperatorRefresh } from "../../refresh";

export const metadata: Metadata = { title: "Sync-Läufe – MalerHub Betreiber" };

export default async function OperatorSyncPage() {
  const operator = await requireOperator();
  const tenants = await loadTenantSyncs(operator);
  const now = new Date();
  const withRuns = tenants.filter((t) => t.runs.length > 0);
  const withoutRuns = tenants.filter((t) => t.runs.length === 0);

  return (
    <OperatorPage title="Sync-Läufe" description={formatStand(now)} actions={<OperatorRefresh />}>
      <p className="max-w-3xl text-base text-muted">
        Der Sync-Dienst im Büro sendet WinWorker-Daten je Datenart. Ein Lauf, der deutlich weniger Zeilen hat
        als der letzte, wird zurückgehalten; freigeben oder verwerfen kann nur der Admin des Betriebs
        (Verwaltung, Importe). Hier stehen nur Laufdaten, keine Inhalte.
      </p>
      {withRuns.length === 0 && (
        <EmptyState title="Noch keine Sync-Läufe">
          Läufe erscheinen, sobald ein Betrieb einen Import-Schlüssel beim Sync-Dienst eingetragen hat.
        </EmptyState>
      )}
      {withRuns.map((t) => {
        const attention = latestPerEntity(t.runs).filter((r) => {
          const h = syncRunHealth(r, now).health;
          return h === "error" || h === "warning";
        }).length;
        return (
          <Panel
            key={t.slug}
            id={t.slug}
            title={t.name}
            aside={
              <span className="flex flex-wrap items-center gap-2">
                {t.status === "suspended" && <StatusBadge health="off">gesperrt</StatusBadge>}
                {attention > 0 ? (
                  <StatusBadge health="warning">{attention} prüfen</StatusBadge>
                ) : (
                  <StatusBadge health="ok">in Ordnung</StatusBadge>
                )}
                <span className="text-base text-muted">
                  letzter Empfang {formatAgo(t.runs[0]?.createdAt ?? null, now)}
                </span>
              </span>
            }
          >
            <SyncRunsTable runs={t.runs} now={now} label={`Sync-Läufe ${t.name}`} />
          </Panel>
        );
      })}
      {withoutRuns.length > 0 && (
        <Panel title="Ohne Sync">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-base">
            {withoutRuns.map((t) => (
              <li key={t.slug}>
                <Link
                  href={`/betreiber/tenants/${t.slug}`}
                  className="flex min-h-12 items-center font-semibold text-accent underline underline-offset-4"
                >
                  {t.name}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </OperatorPage>
  );
}
