import type { Metadata } from "next";
import { requireOperator } from "@/server/operator";
import { loadSystemChecks } from "@/server/operator-overview";
import { SystemList } from "../../operator-sections";
import { formatStand, OperatorPage, Panel } from "../../operator-ui";
import { OperatorRefresh } from "../../refresh";

export const metadata: Metadata = { title: "System – MalerHub Betreiber" };

function uptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return days > 0
    ? `${days} Tg. ${hours} Std.`
    : hours > 0
      ? `${hours} Std. ${minutes} Min.`
      : `${minutes} Min.`;
}

export default async function OperatorSystemPage() {
  const operator = await requireOperator();
  const checks = await loadSystemChecks(operator);
  const now = new Date();
  const facts = [
    ["Build", process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"],
    ["Umgebung", process.env.NODE_ENV ?? "unbekannt"],
    ["Node.js", process.version],
    ["Läuft seit", uptime(process.uptime())],
  ] as const;

  return (
    <OperatorPage title="System" description={formatStand(now)} actions={<OperatorRefresh />}>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
        <Panel title="Prüfungen">
          <SystemList checks={checks} />
          <p className="text-base text-muted">
            Es werden nur Ja/Nein-Angaben gezeigt, nie Werte, Adressen oder Schlüssel. Ändern lässt sich das
            nur in der <code>.env</code> auf dem Server (docs/operations.md).
          </p>
        </Panel>
        <Panel title="Dieser Server">
          <dl className="flex flex-col">
            {facts.map(([label, value]) => (
              <div
                key={label}
                className="flex min-h-12 items-center justify-between gap-4 border-b border-line py-2 last:border-b-0"
              >
                <dt className="font-semibold">{label}</dt>
                <dd className="tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-base text-muted">
            Backups und Wiederherstellung prüft das Backup-Skript selbst und meldet Fehler über denselben
            Alarm-Webhook (docs/backup.md).
          </p>
        </Panel>
      </div>
    </OperatorPage>
  );
}
