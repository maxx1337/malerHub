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

export const metadata: Metadata = { title: "WinWorker-Importe – MalerHub" };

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
                  <div>
                    <Notice tone="warning">
                      Zurückgehalten: neuer Stand mit nur {held.rowCount} Einträgen vom{" "}
                      {formatTime(held.completedAt)} Uhr.
                    </Notice>
                    <HeldRunActions runId={held.id} label={ENTITY_LABELS[entity]} />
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
