import { Camera, ChevronDown, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { StatusChip } from "@/components/status-chip";
import { Notice } from "@/components/ui";
import { formatDateTime, KIND_LABEL, NOTICE_HINT, STATUS_LABEL } from "../domain";
import type { ReportListItem } from "../service";
import { EntryDetails } from "./entry-details";
import { KindTile, ReportStatusChip } from "./kind-tile";
import { ReportPhoto, ReportReply } from "./report-card";

/**
 * Eine Meldung in der Büro-Liste: zugeklappt Art, Datum, Baustelle und Textanfang, aufgeklappt alles
 * samt Aktionen (`children`).
 */
export function ReportEntry({
  report,
  thumbUrl,
  selected,
  children,
}: {
  report: ReportListItem;
  thumbUrl: string | null;
  selected: boolean;
  children?: React.ReactNode;
}) {
  const hint = report.status === "done" ? undefined : NOTICE_HINT[report.kind];
  return (
    <li
      id={`meldung-${report.id}`}
      className="scroll-mt-4 rounded-xl border border-line bg-surface shadow-card"
    >
      <EntryDetails
        id={report.id}
        status={report.status}
        selected={selected}
        summary={
          <summary className="flex min-h-16 cursor-pointer list-none items-start gap-3 rounded-xl p-3 hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-accent md:p-4 [&::-webkit-details-marker]:hidden">
            <KindTile kind={report.kind} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-lg font-bold">{KIND_LABEL[report.kind]}</span>
                <span className="text-base text-muted">{formatDateTime(report.createdAt)}</span>
              </span>
              <span className="text-base text-muted">
                {report.site ? `${report.site.number} · ${report.site.name}` : "Ohne Baustelle"}
              </span>
              <span className="mt-1 line-clamp-1 text-base group-open:hidden">{report.text}</span>
              {(hint || report.hasPhoto) && (
                <span className="mt-2 flex flex-wrap items-center gap-2 group-open:hidden">
                  {hint && (
                    <StatusChip tone="wait" icon={TriangleAlert}>
                      Frist beachten
                    </StatusChip>
                  )}
                  {report.hasPhoto && (
                    <span className="inline-flex items-center gap-1 text-base text-muted">
                      <Camera aria-hidden="true" className="size-5" />
                      Foto
                    </span>
                  )}
                </span>
              )}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="mt-3 size-6 shrink-0 text-muted group-open:rotate-180"
            />
          </summary>
        }
      >
        <div className="mx-3 flex flex-col gap-4 border-t border-line pt-4 pb-4 md:mx-4">
          {hint && <Notice tone="warning">{hint}</Notice>}
          <p className="max-w-prose whitespace-pre-line text-lg">{report.text}</p>
          {thumbUrl && <ReportPhoto report={report} thumbUrl={thumbUrl} />}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <p className="text-base">
              <span className="text-muted">Gemeldet von: </span>
              <strong>{report.reporterName ?? "(gelöscht)"}</strong>
            </p>
            <ReportStatusChip status={report.status}>
              {report.status === "done" && report.doneAt
                ? `${STATUS_LABEL.done} am ${formatDateTime(report.doneAt)}`
                : undefined}
            </ReportStatusChip>
            {report.site && (
              <Link
                href={`/baustellen/${report.site.id}`}
                className="inline-flex min-h-12 items-center text-base font-semibold text-accent underline"
              >
                Baustelle öffnen
              </Link>
            )}
          </div>
          {report.reply && <ReportReply text={report.reply} />}
          {children}
        </div>
      </EntryDetails>
    </li>
  );
}
