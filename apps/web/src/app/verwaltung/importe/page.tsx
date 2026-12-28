import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { ContainerQuery, cardGrid } from "@/components/list-detail";
import { NoAccess, Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { type ImportEntity, listImportRuns } from "@/server/imports";
import { requireUser } from "@/server/session";
import { HeldRunActions } from "./held-run-actions";

export const metadata: Metadata = { title: "WinWorker-Importe" };

const ENTITY_LABELS: Record<ImportEntity, string> = {
  customers: "Kunden",
  sites: "Baustellen",
  employees: "Mitarbeitende",
  materials: "Material",
  assignments: "Einteilung",
  siteContacts: "Ansprechpartner",
  siteItems: "Leistungen",
  siteMaterials: "Baustellenmaterial",
};

const formatTime = (d: Date | null) =>
  d ? d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }) : "–";

export default async function ImportsPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "imports.manage")) return <NoAccess title="WinWorker-Importe" />;
  const runs = await listImportRuns(db(), ctx);
  const isHeld = (entity: ImportEntity) => runs.some((r) => r.entity === entity && r.status === "held");
  // Was auf eine Entscheidung wartet, steht oben.
  const entities = (Object.keys(ENTITY_LABELS) as ImportEntity[]).sort(
    (a, b) => Number(isHeld(b)) - Number(isHeld(a)),
  );

  return (
    <Page title="WinWorker-Importe" back={{ href: "/", label: "Start" }} wide>
      <p className="text-base text-muted">
        Ist ein neuer Stand aus WinWorker viel kleiner als der bisherige, wird er zurückgehalten. Bitte prüfen
        Sie im Büro, ob das stimmt (z. B. viele Kunden gelöscht), und entscheiden Sie dann.
      </p>
      <ContainerQuery>
        <ul className={cardGrid}>
          {entities.map((entity) => {
            const current = runs.find((r) => r.entity === entity && r.status === "complete");
            const held = runs.find((r) => r.entity === entity && r.status === "held");
            return (
              <li
                key={entity}
                className={cn(card, "flex flex-col gap-3 p-4 md:p-6", held && "border-warning")}
              >
                <h2 className="text-xl font-bold">{ENTITY_LABELS[entity]}</h2>
                {current ? (
                  <div className="flex flex-col gap-1">
                    <p className="text-lg font-semibold">Aktueller Stand: {current.rowCount} Einträge</p>
                    <p className="text-base text-muted">vom {formatTime(current.completedAt)} Uhr</p>
                    {(entity === "customers" || entity === "sites") && (
                      <p className="text-base text-muted">
                        {current.appliedAt
                          ? `In die App übernommen am ${formatTime(current.appliedAt)} Uhr.`
                          : "Wird in Kürze in die App übernommen."}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-base text-muted">Noch kein Stand übernommen.</p>
                )}
                {held && (
                  <div className="flex flex-col gap-3">
                    <Notice tone="warning">
                      Zurückgehalten: neuer Stand mit nur {held.rowCount} Einträgen vom{" "}
                      {formatTime(held.completedAt)} Uhr.
                    </Notice>
                    {current && <Comparison before={current.rowCount} after={held.rowCount} />}
                    <HeldRunActions
                      runId={held.id}
                      label={ENTITY_LABELS[entity]}
                      before={current?.rowCount ?? null}
                      after={held.rowCount}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </ContainerQuery>
    </Page>
  );
}

const number = new Intl.NumberFormat("de-DE");
const percent = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 1 });

/** Bisheriger und neuer Stand, damit die Größe des Unterschieds sofort auffällt. */
function Comparison({ before, after }: { before: number; after: number }) {
  const largest = Math.max(before, after, 1);
  const difference = after - before;
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-col gap-2 text-base">
        {[
          { label: "Bisheriger Stand", value: before, bar: "bg-muted" },
          { label: "Neuer Stand", value: after, bar: "bg-warning" },
        ].map(({ label, value, bar }) => (
          <div key={label} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt className="text-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">{number.format(value)}</dd>
            <dd aria-hidden="true" className="col-span-2 h-3 overflow-hidden rounded-full bg-surface-2">
              <div
                className={cn("h-full rounded-full", bar)}
                style={{ width: `${(value / largest) * 100}%` }}
              />
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-lg font-semibold">
        {number.format(Math.abs(difference))} {Math.abs(difference) === 1 ? "Eintrag" : "Einträge"}{" "}
        {difference < 0 ? "weniger" : "mehr"} als bisher
        {before > 0 && ` (${percent.format(difference / before)})`}
      </p>
    </div>
  );
}
