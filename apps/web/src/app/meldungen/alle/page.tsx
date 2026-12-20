import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { InboxSeen } from "@/components/inbox-seen";
import { ListDetail, ListRow } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { Button, EmptyState, LinkButton, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ReminderControl } from "@/modules/reports/components/reminder-control";
import { ReportBoardView } from "@/modules/reports/components/report-board";
import { ReportCard } from "@/modules/reports/components/report-card";
import { StatusButton } from "@/modules/reports/components/status-button";
import {
  BOARD_DONE_DAYS,
  DONE_RETENTION_DAYS,
  formatDateTime,
  KIND_LABEL,
  MODULE_ID,
  REPORT_KINDS,
} from "@/modules/reports/domain";
import { formatRemindAt } from "@/modules/reports/reminders";
import {
  listReportBoard,
  listReports,
  myReminders,
  REPORT_LIST_LIMIT,
  reportSiteFilterOptions,
} from "@/modules/reports/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export const metadata: Metadata = { title: "Alle Meldungen – MalerHub" };

const STATUSES = [
  { id: "open", label: "Offen", empty: "Keine offenen Meldungen." },
  { id: "in_progress", label: "In Arbeit", empty: "Keine Meldungen in Arbeit." },
  { id: "done", label: "Erledigt", empty: "Keine erledigten Meldungen." },
] as const;
type StatusId = (typeof STATUSES)[number]["id"];

const tab = (active: boolean) =>
  `flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 px-2 text-center text-lg font-semibold ${active ? "border-accent bg-accent text-on-accent" : "border-line-strong"}`;
const VIEWS = [
  { id: "liste", label: "Liste" },
  { id: "tafel", label: "Tafel" },
] as const;
const viewTab = (active: boolean) =>
  `flex min-h-12 items-center justify-center rounded-xl border-2 px-5 text-base font-semibold ${active ? "border-accent bg-accent text-on-accent" : "border-line-strong"}`;
const field = "min-h-14 w-full rounded-xl border-2 border-line-strong bg-surface px-4 text-lg";

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AllReportsPage({ searchParams }: { searchParams: Params }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "reports.view")) return <NoAccess title="Meldungen" />;
  await requireModule(ctx, MODULE_ID);
  const params = await searchParams;
  // `erledigt=1` stammt aus älteren Links (z. B. in Push-Nachrichten).
  const wanted = one(params.status) ?? (one(params.erledigt) === "1" ? "done" : "open");
  const status: StatusId = STATUSES.find((s) => s.id === wanted)?.id ?? "open";
  const kindParam = one(params.art);
  const kind = REPORT_KINDS.find((k) => k === kindParam);
  const siteId = one(params.baustelle) || undefined;
  const q = one(params.q)?.trim() || undefined;
  const filtered = Boolean(kind || siteId || q);
  // Die Tafel gibt es nur ab Desktop-Breite (xl); darunter bleibt es bei der Liste, ohne Umschalter.
  const board = one(params.ansicht) === "tafel";

  const now = new Date();
  const [list, siteOptions, boardData] = await Promise.all([
    listReports(db(), ctx, { status, kind, siteId, q }),
    reportSiteFilterOptions(db(), ctx, board ? "all" : status),
    board ? listReportBoard(db(), ctx, { kind, siteId, q }, now) : null,
  ]);
  const reminderAt = await myReminders(db(), ctx, [
    ...list.map((r) => r.id),
    ...(boardData ? [...boardData.open.items, ...boardData.in_progress.items].map((r) => r.id) : []),
  ]);
  const mayManage = can(ctx, "reports.manage");
  const key = signedUrlKey();
  const selected = list.find((r) => r.id === one(params.m)) ?? list[0];

  /** Adresse der Seite mit den aktuellen Filtern; `withBoard` hängt die Tafel an, `withStatus` den Reiter. */
  const href = (opts: { board?: boolean; status?: StatusId | null; filters?: boolean; m?: string } = {}) => {
    const p = new URLSearchParams();
    const st = opts.status === undefined ? status : opts.status;
    if (st && st !== "open") p.set("status", st);
    if (opts.board) p.set("ansicht", "tafel");
    if (opts.filters !== false) {
      if (kind) p.set("art", kind);
      if (siteId) p.set("baustelle", siteId);
      if (q) p.set("q", q);
    }
    if (opts.m) p.set("m", opts.m);
    const s = p.toString();
    return s ? `/meldungen/alle?${s}` : "/meldungen/alle";
  };
  const rowHref = (id: string) => href({ board, m: id });
  const boardTotal = boardData
    ? boardData.open.total + boardData.in_progress.total + boardData.done.total
    : 0;
  const statusLabel = STATUSES.find((s) => s.id === status)?.label ?? "";
  const card = (r: (typeof list)[number], anchorId?: string) => (
    <ReportCard
      key={r.id}
      anchorId={anchorId}
      report={r}
      reporterName={r.reporterName}
      thumbUrl={r.hasPhoto ? signPath(key, `/api/meldungen/fotos/${r.id}/vorschau`) : null}
    >
      {r.status !== "done" && (
        <ReminderControl
          reportId={r.id}
          current={reminderAt.has(r.id) ? formatRemindAt(reminderAt.get(r.id) as Date, now) : null}
        />
      )}
      {mayManage && <StatusButton reportId={r.id} status={r.status} />}
    </ReportCard>
  );

  return (
    <Page title="Meldungen" back={{ href: "/", label: "Start" }} wide>
      <LiveRefresh topics={["reports"]} />
      {status === "open" && mayManage && <InboxSeen inbox="reports" path="/meldungen/alle" />}
      <div className="flex items-center justify-between gap-3">
        <LinkButton href="/meldungen" variant="secondary" className="xl:w-auto">
          Neue Meldung
        </LinkButton>
        <nav className="hidden gap-2 xl:flex" aria-label="Ansicht">
          {VIEWS.map((v) => (
            <Link
              key={v.id}
              href={href({ board: v.id === "tafel" })}
              className={viewTab((v.id === "tafel") === board)}
              aria-current={(v.id === "tafel") === board ? "page" : undefined}
            >
              {v.label}
            </Link>
          ))}
        </nav>
      </div>
      <nav className={cn("flex gap-2", board && "xl:hidden")} aria-label="Status">
        {STATUSES.map((s) => (
          <Link
            key={s.id}
            href={href({ status: s.id, board, filters: false })}
            className={tab(s.id === status)}
            aria-current={s.id === status ? "page" : undefined}
          >
            {s.label}
          </Link>
        ))}
      </nav>
      <form
        method="get"
        action="/meldungen/alle"
        className="flex flex-col gap-3"
        aria-label="Meldungen filtern"
      >
        {status !== "open" && <input type="hidden" name="status" value={status} />}
        {board && <input type="hidden" name="ansicht" value="tafel" />}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Art</span>
            <select name="art" defaultValue={kind ?? ""} className={field}>
              <option value="">Alle Arten</option>
              {REPORT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Baustelle</span>
            <select name="baustelle" defaultValue={siteId ?? ""} className={field}>
              <option value="">Alle Baustellen</option>
              {siteOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Suche</span>
            <input
              type="search"
              name="q"
              defaultValue={q ?? ""}
              maxLength={100}
              placeholder="Text, Nummer oder Name"
              className={field}
            />
          </label>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button type="submit" variant="secondary" className="sm:w-auto">
            Filtern
          </Button>
          {filtered && (
            <Link
              href={href({ board, filters: false })}
              className="inline-flex min-h-14 items-center font-semibold text-accent underline"
            >
              Filter zurücksetzen
            </Link>
          )}
        </div>
      </form>
      {boardData && (
        <div className="hidden xl:block">
          {boardTotal === 0 ? (
            filtered ? (
              <EmptyState title="Keine Treffer für diese Filter">
                Andere Art, Baustelle oder Suchbegriff wählen oder die Filter zurücksetzen.
              </EmptyState>
            ) : (
              <EmptyState title="Keine Meldungen auf der Tafel">
                Offene, in Arbeit genommene und in den letzten {BOARD_DONE_DAYS} Tagen erledigte Meldungen
                stehen hier.{" "}
                <Link href={href({ status: "done", filters: false })} className="font-semibold underline">
                  Ältere erledigte in der Liste
                </Link>
              </EmptyState>
            )
          ) : (
            <ReportBoardView
              board={boardData}
              now={now}
              reminders={reminderAt}
              mayManage={mayManage}
              filtered={filtered}
              detailHref={(r) => href({ status: r.status, m: r.id })}
              listHref={(s) => href({ status: s })}
            />
          )}
        </div>
      )}
      <div className={cn("flex flex-col gap-6", board && "xl:hidden")}>
        <p className="text-base text-muted" role="status">
          {list.length === 1 ? "1 Meldung" : `${list.length} Meldungen`} ({statusLabel})
          {status === "done" &&
            ` · Erledigte Meldungen werden nach ${DONE_RETENTION_DAYS} Tagen samt Foto gelöscht.`}
        </p>
        {list.length === 0 ? (
          filtered ? (
            <EmptyState title="Keine Treffer für diese Filter">
              Andere Art, Baustelle oder Suchbegriff wählen oder die Filter zurücksetzen.
            </EmptyState>
          ) : (
            <EmptyState title={STATUSES.find((s) => s.id === status)?.empty ?? ""} />
          )
        ) : (
          <ListDetail
            listLabel="Meldungen (Auswahl)"
            detailLabel="Meldung (Detail)"
            mobile={
              <ul className="flex flex-col gap-3" aria-label={`${statusLabel}e Meldungen`}>
                {list.map((r) => card(r))}
              </ul>
            }
            list={list.map((r) => (
              <ListRow key={r.id} href={rowHref(r.id)} selected={r.id === selected?.id}>
                <span className="flex flex-wrap items-center justify-between gap-2 text-base text-muted">
                  <span className="font-semibold text-fg">{KIND_LABEL[r.kind]}</span>
                  <span>{formatDateTime(r.createdAt)}</span>
                </span>
                <span className="line-clamp-2 text-base">{r.text}</span>
              </ListRow>
            ))}
            detail={selected && <ul>{card(selected, `meldung-detail-${selected.id}`)}</ul>}
          />
        )}
        {list.length === REPORT_LIST_LIMIT && (
          <Notice>Es werden nur die neuesten {REPORT_LIST_LIMIT} angezeigt.</Notice>
        )}
      </div>
    </Page>
  );
}
