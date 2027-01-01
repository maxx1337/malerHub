import { formatDateTime } from "@malerhub/shared/berlin";
import { Camera, ChevronRight, HardHat, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { RevealRow } from "@/components/reveal-row";
import { StatusChip } from "@/components/status-chip";
import { Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { KIND_LABEL, NOTICE_HINT, STATUS_LABEL } from "../domain";
import type { ReportListItem } from "../service";
import { KeepStatus } from "./keep-status";
import { KindTile, ReportStatusChip } from "./kind-tile";
import { ReportPhoto, ReportReply } from "./report-card";

/** Zeile der Büro-Liste: Art, Textanfang, Baustelle und Zeit. Der Link wählt die Meldung (`?m=`). */
export function ReportRow({
  report,
  href,
  selected,
}: {
  report: ReportListItem;
  href: string;
  selected: boolean;
}) {
  return (
    <li>
      {selected && <RevealRow />}
      <Link
        href={href}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex min-h-16 items-start gap-3 border-l-4 p-3 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-accent md:p-4",
          // Am Handy ersetzt das Detail die Liste, dort gibt es keine markierte Zeile.
          selected ? "border-accent bg-accent-subtle" : "border-transparent hover:bg-surface-2",
        )}
      >
        <KindTile kind={report.kind} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="text-lg font-bold">{KIND_LABEL[report.kind]}</span>
            <span className="text-base text-muted">{formatDateTime(report.createdAt)}</span>
          </span>
          <span className="line-clamp-1 text-base font-semibold wrap-anywhere">{report.text}</span>
          <span className="text-base text-muted">
            {report.site ? `${report.site.number} · ${report.site.name}` : "Ohne Baustelle"}
          </span>
          {((report.status !== "done" && NOTICE_HINT[report.kind]) || report.hasPhoto) && (
            <span className="mt-2 flex flex-wrap items-center gap-2">
              {report.status !== "done" && NOTICE_HINT[report.kind] && (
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
        <ChevronRight aria-hidden="true" className="mt-3 size-6 shrink-0 text-muted" />
      </Link>
    </li>
  );
}

/** Gewählte Meldung mit allen Angaben; `children` sind die Aktionen. */
export function ReportDetail({
  report,
  thumbUrl,
  children,
}: {
  report: ReportListItem;
  thumbUrl: string | null;
  children?: React.ReactNode;
}) {
  const hint = report.status === "done" ? undefined : NOTICE_HINT[report.kind];
  return (
    <>
      <KeepStatus status={report.status} />
      <article aria-labelledby="meldung-titel" className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}>
        <div className="flex items-start gap-3">
          <KindTile kind={report.kind} />
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 id="meldung-titel" className="text-2xl font-bold">
              {KIND_LABEL[report.kind]}
            </h2>
            <p className="text-base text-muted">
              <span>
                Gemeldet von: <strong className="text-fg">{report.reporterName ?? "(gelöscht)"}</strong>
              </span>
              {" · "}
              {formatDateTime(report.createdAt)}
            </p>
          </div>
        </div>
        <ReportStatusChip status={report.status}>
          {report.status === "done" && report.doneAt
            ? `${STATUS_LABEL.done} am ${formatDateTime(report.doneAt)}`
            : undefined}
        </ReportStatusChip>
        {hint && <Notice tone="warning">{hint}</Notice>}
        <p className="max-w-prose whitespace-pre-line text-lg wrap-anywhere">{report.text}</p>
        {/* Vor dem Foto, damit Bearbeiten ohne Scrollen geht. */}
        {children && <div className="border-y border-line py-4">{children}</div>}
        {thumbUrl && <ReportPhoto report={report} thumbUrl={thumbUrl} />}
        {report.site ? (
          <Link
            href={`/baustellen/${report.site.id}`}
            className="flex min-h-14 items-center gap-3 rounded-lg bg-surface-2 px-3 py-2 text-base font-semibold text-accent hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <HardHat aria-hidden="true" className="size-6 shrink-0" />
            <span className="min-w-0 flex-1">
              {report.site.number} · {report.site.name}
            </span>
            <ChevronRight aria-hidden="true" className="size-6 shrink-0" />
          </Link>
        ) : (
          <p className="text-base text-muted">Ohne Baustelle</p>
        )}
        {report.reply && <ReportReply text={report.reply} />}
      </article>
    </>
  );
}
