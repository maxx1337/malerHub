import type { Metadata } from "next";
import { jobsOverview } from "@/server/jobs";
import { requireOperator } from "@/server/operator";
import { JobsTable, JobsUnavailable } from "../../operator-sections";
import { formatStand, OperatorPage, Panel } from "../../operator-ui";
import { OperatorRefresh } from "../../refresh";

export const metadata: Metadata = { title: "Jobs und Zeitpläne – MalerHub Betreiber" };

export default async function OperatorJobsPage() {
  await requireOperator();
  const jobs = await jobsOverview();
  const now = new Date();
  return (
    <OperatorPage title="Jobs und Zeitpläne" description={formatStand(now)} actions={<OperatorRefresh />}>
      <Panel title="Jobs" id="warteschlangen">
        {jobs.state === "ok" ? (
          <JobsTable queues={jobs.queues} now={now} withActions />
        ) : (
          <JobsUnavailable jobs={jobs} />
        )}
      </Panel>
      <Panel title="So lesen Sie die Zahlen">
        <dl className="grid gap-x-6 gap-y-3 text-base md:grid-cols-[auto_1fr]">
          <dt className="font-semibold">Offen</dt>
          <dd>
            Aufträge in der Warteschlange: bereit oder für später geplant (z. B. Wiederholung nach Fehler).
          </dd>
          <dt className="font-semibold">Fehler</dt>
          <dd>
            Gescheiterte Läufe, die noch aufbewahrt werden (einige Tage). Nach dem dritten Fehlversuch geht
            ein Alarm an den Webhook, falls eingerichtet.
          </dd>
          <dt className="font-semibold">Letzter Lauf</dt>
          <dd>
            Der zuletzt vom Zeitplan angelegte Lauf. Angestoßene Läufe (z. B. nach einer neuen Meldung) zählen
            hier nicht.
          </dd>
          <dt className="font-semibold">Ausführen</dt>
          <dd>
            Startet einen zusätzlichen Lauf. Das ist gefahrlos: Jeder Job erledigt nur, was gerade fällig ist,
            und läuft nie doppelt. Fehlertexte stehen nur im Server-Protokoll, nicht hier, weil sie Inhalte
            enthalten können.
          </dd>
        </dl>
      </Panel>
    </OperatorPage>
  );
}
