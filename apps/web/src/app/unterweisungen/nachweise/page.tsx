import { can } from "@malerhub/auth";
import { Ban, CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import { DataTable, RowTh, SortTh, Td, Th } from "@/components/data-table";
import { Field, inputClass } from "@/components/form";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { StatusChip } from "@/components/status-chip";
import { Button, EmptyState } from "@/components/ui";
import { card } from "@/lib/card";
import { readSort, sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import { RowActions } from "@/modules/training/components/entry-actions";
import { SectionNav } from "@/modules/training/components/section-nav";
import { formatDay, MODULE_ID, today } from "@/modules/training/domain";
import { type StoredRecord, storedRecords } from "@/modules/training/service";
import { RECORD_SORTS, searchRows, sortRecords } from "@/modules/training/view";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Nachweise der Unterweisungen" };

const BASE = "/unterweisungen/nachweise";
/** Mehr zeigt die Seite nicht auf einmal, dafür gibt es die Suche. */
const MAX_SHOWN = 100;

function RecordStatus({ record }: { record: StoredRecord }) {
  return record.cancelled ? (
    <StatusChip tone="neutral" icon={Ban}>
      storniert
    </StatusChip>
  ) : (
    <StatusChip tone={record.paperMissing ? "wait" : "ok"} icon={CircleCheck}>
      {record.paperMissing ? "Papierliste fehlt" : "unterschrieben"}
    </StatusChip>
  );
}

/** Alle gespeicherten Nachweise, auch ältere, aus archivierten Themen und nach aufgehobener Zuweisung. */
export default async function RecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; sort?: string; ab?: string }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.view")) return <NoAccess title="Nachweise" />;
  await requireModule(ctx, MODULE_ID);
  const params = await searchParams;
  const all = await storedRecords(db(), ctx);
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const sorting = readSort(params, RECORD_SORTS, { sort: "datum", descending: true });
  const found = sortRecords(searchRows(all, q), sorting);
  const shown = found.slice(0, MAX_SHOWN);
  const mayManage = can(ctx, "training.manage");
  const col = (label: string, column: (typeof RECORD_SORTS)[number]) => (
    <SortTh label={label} {...sortLink(BASE, { q }, sorting, column)} />
  );
  const actions = (r: StoredRecord) => (
    <RowActions person={r.displayName} topic={r.title} record={r} mayManage={mayManage} />
  );
  const signed = (r: StoredRecord) => formatDay(today(r.signedAt));
  return (
    <Page title="Nachweise" back={{ href: "/unterweisungen", label: "Unterweisungen" }} wide>
      <LiveRefresh topics={["training"]} />
      <SectionNav ctx={ctx} active="nachweise" />
      {all.length === 0 ? (
        <EmptyState title="Noch kein Nachweis">
          Ein Nachweis entsteht, wenn jemand eine Unterweisung unterschreibt. Er bleibt drei Jahre
          gespeichert.
        </EmptyState>
      ) : (
        <>
          <form action={BASE} className="flex flex-col gap-3 md:flex-row md:items-end">
            <div className="flex-1">
              <Field label="Person oder Thema suchen">
                <input type="search" name="q" defaultValue={q} maxLength={100} className={inputClass} />
              </Field>
            </div>
            <Button type="submit" variant="secondary" className="md:w-auto">
              Suchen
            </Button>
          </form>
          {shown.length === 0 && <p className="text-lg">Kein Treffer für „{q}“.</p>}
          <ul className="flex flex-col gap-3 xl:hidden" aria-label="Nachweise">
            {shown.map((r) => (
              <li key={r.id} className={cn(card, "flex items-start justify-between gap-3 p-4")}>
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <span className="text-lg font-semibold wrap-anywhere">{r.displayName}</span>
                  <span className="text-lg wrap-anywhere">{r.title}</span>
                  <span className="text-base text-muted">Unterschrieben am {signed(r)}</span>
                  <RecordStatus record={r} />
                </div>
                {actions(r)}
              </li>
            ))}
          </ul>
          {shown.length > 0 && (
            <DataTable label="Nachweise (Tabelle)">
              <thead>
                <tr>
                  {col("Person", "name")}
                  {col("Thema", "thema")}
                  {col("Unterschrieben", "datum")}
                  <Th unsortable="Ergibt sich aus dem Nachweis">Stand</Th>
                  <Th unsortable="Aktionsspalte">
                    <span className="sr-only">Aktionen</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <RowTh>{r.displayName}</RowTh>
                    <Td className="wrap-anywhere">{r.title}</Td>
                    <Td className="whitespace-nowrap tabular-nums">{signed(r)}</Td>
                    <Td className="whitespace-nowrap">
                      <RecordStatus record={r} />
                    </Td>
                    <Td className="py-1.5 text-right">{actions(r)}</Td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
          {found.length > shown.length && (
            <p className="text-lg">
              Die ersten {MAX_SHOWN} von {found.length} Nachweisen. Weitere finden Sie über die Suche.
            </p>
          )}
        </>
      )}
    </Page>
  );
}
