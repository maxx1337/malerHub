import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { InboxSeen } from "@/components/inbox-seen";
import { ListDetail, ListRow } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { ReportCard } from "@/modules/reports/components/report-card";
import { StatusButton } from "@/modules/reports/components/status-button";
import { DONE_RETENTION_DAYS, formatDateTime, KIND_LABEL, MODULE_ID } from "@/modules/reports/domain";
import { listReports, REPORT_LIST_LIMIT } from "@/modules/reports/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export const metadata: Metadata = { title: "Alle Meldungen – MalerHub" };

const tab = (active: boolean) =>
  `flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 text-lg font-semibold ${active ? "border-accent bg-accent text-on-accent" : "border-line-strong"}`;

export default async function AllReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ erledigt?: string | string[]; m?: string | string[] }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "reports.view")) return <NoAccess title="Meldungen" />;
  await requireModule(ctx, MODULE_ID);
  const params = await searchParams;
  const done = params.erledigt === "1";
  const list = await listReports(db(), ctx, { status: done ? "done" : "open" });
  const mayManage = can(ctx, "reports.manage");
  const key = signedUrlKey();
  const selected = list.find((r) => r.id === params.m) ?? list[0];
  const rowHref = (id: string) => `/meldungen/alle?${done ? "erledigt=1&" : ""}m=${id}`;
  const card = (r: (typeof list)[number], anchorId?: string) => (
    <ReportCard
      key={r.id}
      anchorId={anchorId}
      report={r}
      reporterName={r.reporterName}
      thumbUrl={r.hasPhoto ? signPath(key, `/api/meldungen/fotos/${r.id}/vorschau`) : null}
    >
      {mayManage && <StatusButton reportId={r.id} done={r.status === "open"} />}
    </ReportCard>
  );

  return (
    <Page title="Meldungen" back={{ href: "/", label: "Start" }} wide>
      <LiveRefresh topics={["reports"]} />
      {!done && mayManage && <InboxSeen inbox="reports" path="/meldungen/alle" />}
      <LinkButton href="/meldungen" variant="secondary" className="xl:w-auto xl:self-start">
        Neue Meldung
      </LinkButton>
      <nav className="flex gap-3" aria-label="Filter">
        <Link href="/meldungen/alle" className={tab(!done)} aria-current={done ? undefined : "page"}>
          Offen
        </Link>
        <Link
          href="/meldungen/alle?erledigt=1"
          className={tab(done)}
          aria-current={done ? "page" : undefined}
        >
          Erledigt
        </Link>
      </nav>
      {done && (
        <p className="text-base text-muted">
          Erledigte Meldungen werden nach {DONE_RETENTION_DAYS} Tagen samt Foto gelöscht.
        </p>
      )}
      {list.length === 0 ? (
        <p className="text-lg">{done ? "Keine erledigten Meldungen." : "Keine offenen Meldungen."}</p>
      ) : (
        <ListDetail
          listLabel="Meldungen (Auswahl)"
          detailLabel="Meldung (Detail)"
          mobile={
            <ul
              className="flex flex-col gap-3"
              aria-label={done ? "Erledigte Meldungen" : "Offene Meldungen"}
            >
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
