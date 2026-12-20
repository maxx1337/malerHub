import Link from "next/link";
import { Notice } from "@/components/ui";
import { formatDateTime, KIND_LABEL, NOTICE_HINT, STATUS_LABEL } from "../domain";
import type { ReportItem } from "../service";

/**
 * Eine Meldung als Karte (Server-Komponente). Die Liste lädt nur das Vorschaubild (kurzlebige
 * signierte URL); ein Tipp darauf öffnet die Detailansicht mit dem Original und Zoom.
 */
export function ReportCard({
  report,
  thumbUrl,
  reporterName,
  anchorId = `meldung-${report.id}`,
  children,
}: {
  report: ReportItem;
  thumbUrl: string | null;
  /** Nur in der Büro-Ansicht; `null` = Person gelöscht. */
  reporterName?: string | null;
  /** Eindeutig je Seite: bei doppelt gezeigter Karte (Liste und Detail) für eine davon ändern. */
  anchorId?: string;
  children?: React.ReactNode;
}) {
  return (
    <li
      id={anchorId}
      className={`flex scroll-mt-4 flex-col gap-2 rounded-xl border-2 p-4 ${report.status === "done" ? "border-line bg-surface-2" : "border-line"}`}
    >
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-lg bg-accent-subtle px-2 py-1 text-base font-semibold text-fg">
          {KIND_LABEL[report.kind]}
        </span>
        <span className="text-base text-muted">{formatDateTime(report.createdAt)}</span>
      </p>
      <p className="text-base font-semibold text-muted">
        {report.site ? (
          <Link href={`/baustellen/${report.site.id}`} className="underline">
            Baustelle {report.site.number} – {report.site.name}
          </Link>
        ) : (
          "Ohne Baustelle"
        )}
      </p>
      {reporterName !== undefined && report.status !== "done" && NOTICE_HINT[report.kind] && (
        <Notice tone="warning">{NOTICE_HINT[report.kind]}</Notice>
      )}
      <p className="whitespace-pre-line text-lg">{report.text}</p>
      {reporterName !== undefined && (
        <p className="text-base text-muted">Gemeldet von: {reporterName ?? "(gelöscht)"}</p>
      )}
      {thumbUrl && (
        <Link
          href={`/meldungen/foto/${report.id}`}
          className="flex min-h-14 flex-col gap-2 self-start rounded-xl"
          aria-label={`Foto zur Meldung vergrößern: ${KIND_LABEL[report.kind]}`}
        >
          {/* Bewusst nicht „lazy“: Die URL gilt nur 120 s, später nachgeladene Bilder wären abgelaufen. */}
          {/* biome-ignore lint/performance/noImgElement: kurzlebige signierte URL, darf nicht optimiert/gecacht werden */}
          <img
            src={thumbUrl}
            alt={`Foto zur Meldung: ${KIND_LABEL[report.kind]}`}
            className="max-h-72 w-auto max-w-full rounded-xl border-2 border-line"
          />
          <span className="text-base font-semibold text-accent underline">Foto vergrößern</span>
        </Link>
      )}
      <p className="text-base font-semibold">
        {report.status === "done" && report.doneAt
          ? `${STATUS_LABEL.done} am ${formatDateTime(report.doneAt)}`
          : STATUS_LABEL[report.status]}
      </p>
      {report.reply && (
        <div className="rounded-xl border-2 border-line-strong bg-surface p-3">
          <p className="text-base font-semibold text-muted">Antwort vom Büro</p>
          <p className="whitespace-pre-line text-lg">{report.reply}</p>
        </div>
      )}
      {children}
    </li>
  );
}
