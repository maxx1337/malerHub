import { can } from "@malerhub/auth";
import { Columns3, List, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import * as z from "zod";
import { FilterPanel } from "@/components/filter-panel";
import { FilterTabs } from "@/components/filter-tabs";
import { inputClass } from "@/components/form";
import { InboxSeen } from "@/components/inbox-seen";
import { ContainerQuery, hiddenBesideDetail, ListDetail } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { Button, EmptyState, LinkButton, Notice } from "@/components/ui";
import { cardList } from "@/lib/card";
import { cn } from "@/lib/utils";
import { ReminderControl } from "@/modules/reports/components/reminder-control";
import { ReportBoardView } from "@/modules/reports/components/report-board";
import { ReportDetail, ReportRow } from "@/modules/reports/components/report-inbox";
import { StatusButton } from "@/modules/reports/components/status-button";
import {
  BOARD_DONE_DAYS,
  DONE_RETENTION_DAYS,
  KIND_LABEL,
  MODULE_ID,
  REPORT_KINDS,
} from "@/modules/reports/domain";
import { openReportCount, reportStatusOf } from "@/modules/reports/office-view";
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

export const metadata: Metadata = { title: "Alle Meldungen" };

const STATUSES = [
  { id: "open", label: "Offen", empty: "Keine offenen Meldungen." },
  { id: "in_progress", label: "In Arbeit", empty: "Keine Meldungen in Arbeit." },
  { id: "done", label: "Erledigt", empty: "Keine erledigten Meldungen." },
] as const;
type StatusId = (typeof STATUSES)[number]["id"];

const VIEWS = [
  { id: "liste", label: "Liste", icon: List },
  { id: "tafel", label: "Tafel", icon: Columns3 },
] as const;
const viewTab = (active: boolean) =>
  cn(
    "flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 text-base font-semibold focus-visible:outline-3 focus-visible:outline-accent",
    active ? "bg-accent-subtle text-accent" : "text-muted hover:bg-surface-2",
  );

type Params = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AllReportsPage({ searchParams }: { searchParams: Params }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "reports.view")) return <NoAccess title="Meldungen" />;
  await requireModule(ctx, MODULE_ID);
  const params = await searchParams;
  // `erledigt=1` stammt aus älteren Links (z. B. in Push-Nachrichten).
  const wantedStatus = one(params.status) ?? (one(params.erledigt) === "1" ? "done" : undefined);
  const wantedId = z.uuid().safeParse(one(params.m)).data;
  // Link nur mit Meldung (Startseite, Suche): der Reiter folgt ihrem Status.
  const wanted = wantedStatus ?? (wantedId ? await reportStatusOf(db(), ctx, wantedId) : null);
  const status: StatusId = STATUSES.find((s) => s.id === wanted)?.id ?? "open";
  const kindParam = one(params.art);
  const kind = REPORT_KINDS.find((k) => k === kindParam);
  const siteId = one(params.baustelle) || undefined;
  const q = one(params.q)?.trim() || undefined;
  const filtered = Boolean(kind || siteId || q);
  // Die Tafel gibt es nur ab Desktop-Breite (xl); darunter bleibt es bei der Liste, ohne Umschalter.
  const board = one(params.ansicht) === "tafel";

  const now = new Date();
  const [list, siteOptions, boardData, openCount] = await Promise.all([
    listReports(db(), ctx, { status, kind, siteId, q }),
    // Mit gewählter Baustelle alle anbieten, damit der Filter beim Wechsel des Reiters sichtbar bleibt.
    reportSiteFilterOptions(db(), ctx, board || siteId ? "all" : status),
    board ? listReportBoard(db(), ctx, { kind, siteId, q }, now) : null,
    openReportCount(db(), ctx),
  ]);
  const reminderAt = await myReminders(db(), ctx, [
    ...list.map((r) => r.id),
    ...(boardData ? [...boardData.open.items, ...boardData.in_progress.items].map((r) => r.id) : []),
  ]);
  const mayManage = can(ctx, "reports.manage");
  const key = signedUrlKey();

  /** Adresse der Seite mit den aktuellen Filtern; `withBoard` hängt die Tafel an, `withStatus` den Reiter. */
  const href = (opts: { board?: boolean; status?: StatusId | null; filters?: boolean; m?: string } = {}) => {
    const p = new URLSearchParams();
    const st = opts.status === undefined ? status : opts.status;
    // Mit gewählter Meldung immer nennen, sonst folgt der Reiter ihrem Status.
    if (st && (st !== "open" || opts.m)) p.set("status", st);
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
  const boardTotal = boardData
    ? boardData.open.total + boardData.in_progress.total + boardData.done.total
    : 0;
  const statusLabel = STATUSES.find((s) => s.id === status)?.label ?? "";
  const reminder = (r: (typeof list)[number]) =>
    r.status !== "done" && (
      <ReminderControl
        reportId={r.id}
        current={reminderAt.has(r.id) ? formatRemindAt(reminderAt.get(r.id) as Date, now) : null}
      />
    );
  // Nur ausdrücklich gewählt (`?m=`) und noch in diesem Reiter; nach einem Statuswechsel wieder die Liste.
  const selected = board ? undefined : list.find((r) => r.id === wantedId);
  // Am Handy ist das Detail ein eigener Bildschirm, ab 800 px Platz steht es neben der Liste.
  const listOnly = selected && hiddenBesideDetail;

  return (
    <Page
      title="Meldungen"
      back={{ href: "/", label: "Start" }}
      wide
      action={
        <LinkButton href="/meldungen" className={cn("md:w-auto", selected && "max-md:hidden")}>
          <Plus aria-hidden="true" className="size-6 shrink-0" />
          Neue Meldung
        </LinkButton>
      }
    >
      <LiveRefresh topics={["reports"]} />
      {/* Nur die ungefilterte Liste gilt als angesehen, sonst fehlt vielleicht gerade die neue Meldung. */}
      {status === "open" && !filtered && mayManage && (
        <InboxSeen inbox="reports" path="/meldungen/alle" shown={list[0]?.id ?? ""} />
      )}
      <ContainerQuery className="flex flex-col gap-6">
        <div className={cn("flex flex-wrap items-center gap-4", listOnly)}>
          <div className={cn("min-w-0 flex-1", board && "xl:hidden")}>
            <FilterTabs
              label="Status"
              active={status}
              items={STATUSES.map((s) => ({
                id: s.id,
                label: s.label,
                href: href({ status: s.id, board }),
                count: s.id === "open" ? openCount : undefined,
              }))}
            />
          </div>
          <nav
            className="hidden gap-1 rounded-xl border border-line bg-surface p-1 xl:flex"
            aria-label="Ansicht"
          >
            {VIEWS.map((v) => (
              <Link
                key={v.id}
                href={href({ board: v.id === "tafel" })}
                className={viewTab((v.id === "tafel") === board)}
                aria-current={(v.id === "tafel") === board ? "page" : undefined}
              >
                <v.icon aria-hidden="true" className="size-5" />
                {v.label}
              </Link>
            ))}
          </nav>
        </div>
        <FilterPanel active={[kind, siteId, q].filter(Boolean).length} className={listOnly}>
          <form
            method="get"
            action="/meldungen/alle"
            className="grid grid-cols-2 items-end gap-3 md:grid-cols-[1fr_1fr_1.25fr_auto]"
            aria-label="Meldungen filtern"
          >
            {status !== "open" && <input type="hidden" name="status" value={status} />}
            {board && <input type="hidden" name="ansicht" value="tafel" />}
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold">Art</span>
              <select name="art" defaultValue={kind ?? ""} className={`${inputClass} min-w-0`}>
                <option value="">Alle Arten</option>
                {REPORT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold">Baustelle</span>
              <select name="baustelle" defaultValue={siteId ?? ""} className={`${inputClass} min-w-0`}>
                <option value="">Alle Baustellen</option>
                {siteOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="col-span-2 flex items-end gap-3 md:contents">
              <label className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-semibold">Suche</span>
                <input
                  type="search"
                  name="q"
                  defaultValue={q ?? ""}
                  maxLength={100}
                  placeholder="Text, Nummer oder Name"
                  className={`${inputClass} min-w-0`}
                />
              </label>
              <Button type="submit" variant="secondary" className="w-auto shrink-0">
                Filtern
              </Button>
            </div>
          </form>
        </FilterPanel>
        {filtered && (
          <Link
            href={href({ board, filters: false })}
            className={cn(
              "-mt-3 inline-flex min-h-12 items-center self-start font-semibold text-accent underline",
              listOnly,
            )}
          >
            Filter zurücksetzen
          </Link>
        )}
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
        <div className={cn("flex flex-col gap-4", board && "xl:hidden")}>
          <p className={cn("text-base text-muted", listOnly)} role="status">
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
              detailLabel="Gewählte Meldung"
              placeholder="Wählen Sie links eine Meldung, um sie zu lesen und zu bearbeiten."
              back={{ href: href(), label: "Alle Meldungen" }}
              list={
                <ul className={cardList} aria-label={`${statusLabel}e Meldungen`}>
                  {list.map((r) => (
                    <ReportRow
                      key={r.id}
                      report={r}
                      selected={r === selected}
                      href={href({ status: r.status, m: r.id })}
                    />
                  ))}
                </ul>
              }
              detail={
                selected && (
                  <ReportDetail
                    key={selected.id}
                    report={selected}
                    thumbUrl={
                      selected.hasPhoto ? signPath(key, `/api/meldungen/fotos/${selected.id}/vorschau`) : null
                    }
                  >
                    {mayManage ? (
                      <StatusButton
                        reportId={selected.id}
                        status={selected.status}
                        before={reminder(selected)}
                      />
                    ) : (
                      reminder(selected)
                    )}
                  </ReportDetail>
                )
              }
            />
          )}
          {list.length === REPORT_LIST_LIMIT && (
            <Notice>Es werden nur die neuesten {REPORT_LIST_LIMIT} angezeigt.</Notice>
          )}
        </div>
      </ContainerQuery>
    </Page>
  );
}
