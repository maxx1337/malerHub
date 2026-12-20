import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { InboxSeen } from "@/components/inbox-seen";
import { ListDetail, ListRow } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { Button, EmptyState, LinkButton, Notice } from "@/components/ui";
import { ReminderControl } from "@/modules/reports/components/reminder-control";
import { ReportCard } from "@/modules/reports/components/report-card";
import { StatusButton } from "@/modules/reports/components/status-button";
import {
  DONE_RETENTION_DAYS,
  formatDateTime,
  KIND_LABEL,
  MODULE_ID,
  REPORT_KINDS,
} from "@/modules/reports/domain";
import { formatRemindAt } from "@/modules/reports/reminders";
import {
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

  const [list, siteOptions] = await Promise.all([
    listReports(db(), ctx, { status, kind, siteId, q }),
    reportSiteFilterOptions(db(), ctx, status),
  ]);
  const reminderAt = await myReminders(
    db(),
    ctx,
    list.map((r) => r.id),
  );
  const now = new Date();
  const mayManage = can(ctx, "reports.manage");
  const key = signedUrlKey();
  const selected = list.find((r) => r.id === one(params.m)) ?? list[0];

  const query = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    if (status !== "open") p.set("status", status);
    if (kind) p.set("art", kind);
    if (siteId) p.set("baustelle", siteId);
    if (q) p.set("q", q);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    const s = p.toString();
    return s ? `/meldungen/alle?${s}` : "/meldungen/alle";
  };
  const rowHref = (id: string) => query({ m: id });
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
      <LinkButton href="/meldungen" variant="secondary" className="xl:w-auto xl:self-start">
        Neue Meldung
      </LinkButton>
      <nav className="flex gap-2" aria-label="Status">
        {STATUSES.map((s) => (
          <Link
            key={s.id}
            href={s.id === "open" ? "/meldungen/alle" : `/meldungen/alle?status=${s.id}`}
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
              href={status === "open" ? "/meldungen/alle" : `/meldungen/alle?status=${status}`}
              className="inline-flex min-h-14 items-center font-semibold text-accent underline"
            >
              Filter zurücksetzen
            </Link>
          )}
        </div>
      </form>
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
    </Page>
  );
}
