import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { InboxSeen } from "@/components/inbox-seen";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { ReportCard } from "@/modules/reports/components/report-card";
import { StatusButton } from "@/modules/reports/components/status-button";
import { DONE_RETENTION_DAYS, MODULE_ID } from "@/modules/reports/domain";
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
  searchParams: Promise<{ erledigt?: string | string[] }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "reports.view")) return <NoAccess title="Meldungen" />;
  await requireModule(ctx, MODULE_ID);
  const done = (await searchParams).erledigt === "1";
  const list = await listReports(db(), ctx, { status: done ? "done" : "open" });
  const mayManage = can(ctx, "reports.manage");
  const key = signedUrlKey();

  return (
    <Page title="Meldungen" back={{ href: "/", label: "Start" }}>
      <LiveRefresh topics={["reports"]} />
      {!done && mayManage && <InboxSeen inbox="reports" path="/meldungen/alle" />}
      <LinkButton href="/meldungen" variant="secondary" className="lg:w-auto lg:self-start">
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
        <ul className="flex flex-col gap-3" aria-label={done ? "Erledigte Meldungen" : "Offene Meldungen"}>
          {list.map((r) => (
            <ReportCard
              key={r.id}
              report={r}
              reporterName={r.reporterName}
              thumbUrl={r.hasPhoto ? signPath(key, `/api/meldungen/fotos/${r.id}/vorschau`) : null}
            >
              {mayManage && <StatusButton reportId={r.id} done={r.status === "open"} />}
            </ReportCard>
          ))}
        </ul>
      )}
      {list.length === REPORT_LIST_LIMIT && (
        <Notice>Es werden nur die neuesten {REPORT_LIST_LIMIT} angezeigt.</Notice>
      )}
    </Page>
  );
}
