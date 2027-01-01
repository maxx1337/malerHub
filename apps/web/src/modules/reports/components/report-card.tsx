import { formatDateTime } from "@malerhub/shared/berlin";
import Link from "next/link";
import { ReadReceipt } from "@/components/read-receipt";
import { Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { KIND_LABEL, NOTICE_HINT, STATUS_LABEL } from "../domain";
import type { ReportItem } from "../service";
import { KindTile, ReportStatusChip } from "./kind-tile";

/** Vorschaubild mit Weg zum Original (Zoom). Die Adresse des Bildes ist signiert und kurzlebig. */
export function ReportPhoto({ report, thumbUrl }: { report: ReportItem; thumbUrl: string }) {
  return (
    <Link
      href={`/meldungen/foto/${report.id}`}
      className="flex min-h-14 max-w-full flex-col gap-2 self-start rounded-xl focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
      aria-label={`Foto zur Meldung vergrößern: ${KIND_LABEL[report.kind]}`}
    >
      {/* Bewusst nicht „lazy“: Die URL gilt nur 120 s, später nachgeladene Bilder wären abgelaufen. */}
      {/* biome-ignore lint/performance/noImgElement: kurzlebige signierte URL, darf nicht optimiert/gecacht werden */}
      <img
        src={thumbUrl}
        alt={`Foto zur Meldung: ${KIND_LABEL[report.kind]}`}
        className="max-h-72 w-auto max-w-full rounded-xl border border-line"
      />
      <span className="text-base font-semibold text-accent underline">Foto vergrößern</span>
    </Link>
  );
}

/** Antwort des Büros an die meldende Person. */
export function ReportReply({ text }: { text: string }) {
  return (
    <div className="rounded-lg border-l-4 border-accent bg-accent-subtle p-3">
      <p className="text-base font-semibold text-muted">Antwort vom Büro</p>
      <p className="whitespace-pre-line text-lg">{text}</p>
    </div>
  );
}

/**
 * Eine Meldung als Karte (Server-Komponente). Die Liste lädt nur das Vorschaubild (kurzlebige
 * signierte URL); ein Tipp darauf öffnet die Detailansicht mit dem Original und Zoom.
 */
export function ReportCard({
  report,
  thumbUrl,
  reporterName,
  seen,
  anchorId = `meldung-${report.id}`,
  children,
}: {
  report: ReportItem;
  thumbUrl: string | null;
  /** Nur in der Büro-Ansicht; `null` = Person gelöscht. */
  reporterName?: string | null;
  /** Nur bei eigenen Meldungen: Hat das Büro sie gesehen? */
  seen?: boolean;
  /** Eindeutig je Seite: bei doppelt gezeigter Karte (Liste und Detail) für eine davon ändern. */
  anchorId?: string;
  children?: React.ReactNode;
}) {
  return (
    <li
      id={anchorId}
      className={cn(
        "flex scroll-mt-4 flex-col gap-3 rounded-xl border border-line p-4",
        report.status === "done" ? "bg-surface-2" : "bg-surface shadow-card",
      )}
    >
      <div className="flex items-start gap-3">
        <KindTile kind={report.kind} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-lg font-bold">{KIND_LABEL[report.kind]}</span>
            <span className="text-base text-muted">{formatDateTime(report.createdAt)}</span>
          </p>
          <p className="text-base text-muted">
            {report.site ? (
              <Link
                href={`/baustellen/${report.site.id}`}
                className="inline-flex min-h-12 items-center underline"
              >
                Baustelle {report.site.number} – {report.site.name}
              </Link>
            ) : (
              "Ohne Baustelle"
            )}
          </p>
        </div>
      </div>
      {reporterName !== undefined && report.status !== "done" && NOTICE_HINT[report.kind] && (
        <Notice tone="warning">{NOTICE_HINT[report.kind]}</Notice>
      )}
      <p className="whitespace-pre-line text-lg">{report.text}</p>
      {thumbUrl && <ReportPhoto report={report} thumbUrl={thumbUrl} />}
      {reporterName !== undefined && (
        <p className="text-base text-muted">Gemeldet von: {reporterName ?? "(gelöscht)"}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <ReportStatusChip status={report.status}>
          {report.status === "done" && report.doneAt
            ? `${STATUS_LABEL.done} am ${formatDateTime(report.doneAt)}`
            : undefined}
        </ReportStatusChip>
        {seen !== undefined && (
          <ReadReceipt
            state={seen ? "seen" : "sent"}
            label={seen ? "Das Büro hat die Meldung gesehen." : "Gesendet, vom Büro noch nicht gesehen."}
          >
            {seen ? "Gesehen" : "Gesendet"}
          </ReadReceipt>
        )}
      </div>
      {report.reply && <ReportReply text={report.reply} />}
      {children}
    </li>
  );
}
