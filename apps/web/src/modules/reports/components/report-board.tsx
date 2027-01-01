import { formatDateTime } from "@malerhub/shared/berlin";
import { Bell, Camera, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { BOARD_DONE_DAYS, formatAge, formatAgo, KIND_LABEL, NOTICE_KINDS, STATUS_LABEL } from "../domain";
import { formatRemindAt } from "../reminders";
import { REPORT_LIST_LIMIT, type ReportBoard, type ReportBoardColumn, type ReportItem } from "../service";
import { StatusButton } from "./status-button";

const COLUMNS = [
  { status: "open", empty: "Keine offenen Meldungen." },
  { status: "in_progress", empty: "Nichts in Arbeit." },
  { status: "done", empty: "In den letzten Tagen nichts erledigt." },
] as const;

/** Art der Meldung: Meldungen mit Anzeigepflicht mit Warnzeichen und Text, nie nur über Farbe. */
function KindBadge({ kind }: { kind: ReportItem["kind"] }) {
  const notice = NOTICE_KINDS.includes(kind);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-base font-semibold text-fg",
        notice ? "border border-warning bg-warning-subtle" : "bg-accent-subtle",
      )}
    >
      {notice && <TriangleAlert aria-hidden="true" className="size-4 text-warning" strokeWidth={2.5} />}
      {KIND_LABEL[kind]}
    </span>
  );
}

function BoardCard({
  report,
  now,
  detailHref,
  reminder,
  mayManage,
}: {
  report: ReportItem;
  now: Date;
  detailHref: string;
  reminder: Date | undefined;
  mayManage: boolean;
}) {
  const done = report.status === "done" && report.doneAt;
  const since = done ? formatAgo(report.doneAt as Date, now) : formatAge(report.createdAt, now);
  const at = done ? (report.doneAt as Date) : report.createdAt;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <KindBadge kind={report.kind} />
        <time dateTime={at.toISOString()} title={formatDateTime(at)} className="text-base text-muted">
          {done ? `Erledigt ${since}` : since}
        </time>
      </div>
      <p className="text-base text-muted">
        {report.site ? (
          <Link
            href={`/baustellen/${report.site.id}`}
            className="inline-flex min-h-12 items-center underline"
          >
            {report.site.number} – {report.site.name}
          </Link>
        ) : (
          "Ohne Baustelle"
        )}
      </p>
      <Link
        href={detailHref}
        className="line-clamp-2 text-base font-semibold hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
        title="Details öffnen"
      >
        {report.text}
      </Link>
      {(report.hasPhoto || reminder) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-muted">
          {report.hasPhoto && (
            <span className="inline-flex items-center gap-1">
              <Camera aria-hidden="true" className="size-4" />
              Foto
            </span>
          )}
          {reminder && (
            <span className="inline-flex items-center gap-1">
              <Bell aria-hidden="true" className="size-4" />
              Erinnerung: {formatRemindAt(reminder, now)}
            </span>
          )}
        </p>
      )}
      {mayManage && <StatusButton reportId={report.id} status={report.status} compact />}
    </li>
  );
}

/**
 * Tafel (Kanban) für das Büro: Offen, In Arbeit, Erledigt (nur die letzten Tage) nebeneinander.
 * Statuswechsel über Knöpfe statt Ziehen (WCAG 2.2, 2.5.7: jede Aktion ohne Ziehen möglich).
 * Server-Komponente; die Seite entscheidet, ab welcher Breite sie sichtbar ist.
 */
export function ReportBoardView({
  board,
  now,
  reminders,
  mayManage,
  filtered,
  detailHref,
  listHref,
}: {
  board: ReportBoard;
  now: Date;
  reminders: ReadonlyMap<string, Date>;
  mayManage: boolean;
  filtered: boolean;
  /** Detailansicht der Meldung (Liste mit Auswahl). */
  detailHref: (report: ReportItem) => string;
  /** Liste im Status, mit denselben Filtern. */
  listHref: (status: ReportItem["status"]) => string;
}) {
  const column = (status: ReportItem["status"]): ReportBoardColumn => board[status];
  return (
    <div className="grid grid-cols-3 items-start gap-4">
      {COLUMNS.map(({ status, empty }) => {
        const { items, total } = column(status);
        const headingId = `tafel-${status}`;
        return (
          <section
            key={status}
            aria-labelledby={headingId}
            className="flex min-w-0 flex-col gap-3 rounded-xl bg-surface-2 p-3"
          >
            <h2 id={headingId} className="flex items-baseline justify-between gap-2 text-xl font-bold">
              {STATUS_LABEL[status]}
              <span className="text-base font-semibold text-muted">
                {total}
                <span className="sr-only"> {total === 1 ? "Meldung" : "Meldungen"}</span>
              </span>
            </h2>
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line-strong p-3 text-base text-muted">
                {filtered ? "Keine Treffer." : empty}
              </p>
            ) : (
              <ul className="flex flex-col gap-3" aria-labelledby={headingId}>
                {items.map((r) => (
                  <BoardCard
                    key={r.id}
                    report={r}
                    now={now}
                    detailHref={detailHref(r)}
                    reminder={reminders.get(r.id)}
                    mayManage={mayManage}
                  />
                ))}
              </ul>
            )}
            {total > items.length && (
              <Notice>
                Es werden nur die neuesten {REPORT_LIST_LIMIT} angezeigt.{" "}
                <Link href={listHref(status)} className="font-semibold underline">
                  Alle in der Liste
                </Link>
              </Notice>
            )}
            {status === "done" && (
              <p className="text-base text-muted">
                Nur die letzten {BOARD_DONE_DAYS} Tage.{" "}
                <Link
                  href={listHref("done")}
                  className="inline-flex min-h-12 items-center font-semibold text-accent underline"
                >
                  Ältere erledigte in der Liste
                </Link>
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
