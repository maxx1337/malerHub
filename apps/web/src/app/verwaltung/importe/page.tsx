import { can } from "@malerhub/auth";
import { importRuns } from "@malerhub/db";
import { desc, ne } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { HeldRunActions } from "./held-run-actions";

export const metadata: Metadata = { title: "WinWorker-Importe – MalerHub" };

const ENTITY_LABELS: Record<(typeof importRuns.$inferSelect)["entity"], string> = {
  customers: "Kunden",
  sites: "Baustellen",
  employees: "Mitarbeitende",
  materials: "Material",
};

const formatTime = (d: Date | null) =>
  d ? d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }) : "–";

export default async function ImportsPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "imports.manage")) {
    return (
      <Page title="WinWorker-Importe">
        <Notice tone="error">Dafür haben Sie keine Berechtigung.</Notice>
      </Page>
    );
  }
  // Nur Laufstatus; die Inhalte (Staging-Zeilen) sind für die App nicht lesbar.
  const runs = await db().withTenant(ctx, (tx) =>
    tx
      .select({
        id: importRuns.id,
        entity: importRuns.entity,
        status: importRuns.status,
        rowCount: importRuns.rowCount,
        completedAt: importRuns.completedAt,
        appliedAt: importRuns.appliedAt,
      })
      .from(importRuns)
      .where(ne(importRuns.status, "receiving"))
      .orderBy(desc(importRuns.completedAt)),
  );
  const entities = Object.keys(ENTITY_LABELS) as (keyof typeof ENTITY_LABELS)[];

  return (
    <Page title="WinWorker-Importe">
      <Link href="/" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      <p className="text-base text-neutral-700">
        Ist ein neuer Stand aus WinWorker viel kleiner als der bisherige, wird er zurückgehalten. Bitte prüfen
        Sie im Büro, ob das stimmt (z. B. viele Kunden gelöscht), und entscheiden Sie dann.
      </p>
      <ul className="flex flex-col gap-3">
        {entities.map((entity) => {
          const current = runs.find((r) => r.entity === entity && r.status === "complete");
          const held = runs.find((r) => r.entity === entity && r.status === "held");
          return (
            <li key={entity} className="rounded-xl border-2 border-neutral-200 p-4">
              <h2 className="text-lg font-semibold">{ENTITY_LABELS[entity]}</h2>
              <p className="text-base text-neutral-700">
                {current
                  ? `Aktueller Stand: ${current.rowCount} Einträge vom ${formatTime(current.completedAt)} Uhr`
                  : "Noch kein Stand übernommen."}
              </p>
              {current && (entity === "customers" || entity === "sites") && (
                <p className="text-base text-neutral-700">
                  {current.appliedAt
                    ? `In die App übernommen am ${formatTime(current.appliedAt)} Uhr.`
                    : "Wird in Kürze in die App übernommen."}
                </p>
              )}
              {held && (
                <div className="mt-3">
                  <Notice>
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
    </Page>
  );
}
