import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { ContainerQuery } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { EmptyState } from "@/components/ui";
import { OfflineSnapshot } from "@/modules/reports/components/offline-snapshot";
import { PendingReports } from "@/modules/reports/components/pending-reports";
import { ReminderControl } from "@/modules/reports/components/reminder-control";
import { ReportCard } from "@/modules/reports/components/report-card";
import { ReportForm } from "@/modules/reports/components/report-form";
import { MODULE_ID } from "@/modules/reports/domain";
import { firstNameOf } from "@/modules/reports/offline-store";
import { formatRemindAt } from "@/modules/reports/reminders";
import { myReminders, myReports, siteOptions } from "@/modules/reports/service";
import { db, jobsDb } from "@/server/db";
import { voiceInputEnabled } from "@/server/env";
import { requireModule } from "@/server/modules";
import { reportsSeenByOffice } from "@/server/read-receipts";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export const metadata: Metadata = { title: "Neue Meldung" };

export default async function ReportsPage() {
  const { ctx, displayName } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const [sites, mine] = await Promise.all([siteOptions(db(), ctx), myReports(db(), ctx)]);
  const ids = mine.map((r) => r.id);
  const [reminderAt, seen] = await Promise.all([
    myReminders(db(), ctx, ids),
    reportsSeenByOffice(jobsDb(), ctx, ids),
  ]);
  const now = new Date();
  const key = signedUrlKey();

  return (
    <Page
      title="Neue Meldung"
      back={
        can(ctx, "reports.view")
          ? { href: "/meldungen/alle", label: "Meldungen" }
          : { href: "/", label: "Start" }
      }
      wide
    >
      <LiveRefresh topics={["reports"]} />
      <OfflineSnapshot ownerId={ctx.userId} firstName={firstNameOf(displayName)} sites={sites} />
      {/* Ab 800 px Platz: Formular (höchstens 640 px) und eigene Meldungen nebeneinander. */}
      <ContainerQuery>
        <div className="grid grid-cols-1 gap-6 @min-[800px]:grid-cols-[minmax(0,40rem)_minmax(20rem,1fr)] @min-[800px]:items-start @min-[800px]:gap-8">
          <div className="flex w-full max-w-[40rem] flex-col gap-3">
            {/* Sprunglink nur einspaltig: daneben ist die Liste schon zu sehen. */}
            <a
              href="#meine"
              className="inline-flex min-h-12 items-center self-start rounded-lg text-lg font-semibold text-accent underline focus-visible:outline-3 focus-visible:outline-accent @min-[800px]:hidden"
            >
              Meine Meldungen
            </a>
            <ReportForm ownerId={ctx.userId} sites={sites} voice={voiceInputEnabled()} />
          </div>
          <section
            className="flex w-full max-w-[40rem] flex-col gap-3 border-t border-line pt-6 @min-[800px]:border-t-0 @min-[800px]:pt-0"
            aria-labelledby="meine"
          >
            <h2 id="meine" className="scroll-mt-4 text-2xl font-bold">
              Meine Meldungen
            </h2>
            <PendingReports ownerId={ctx.userId} sites={sites} />
            {mine.length === 0 ? (
              <EmptyState title="Noch keine Meldungen.">
                Was Sie melden, steht danach hier mit dem Stand im Büro.
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-3" aria-label="Meine Meldungen">
                {mine.map((r) => (
                  <ReportCard
                    key={r.id}
                    report={r}
                    // In Arbeit heißt auch: gesehen. Bei „Erledigt“ sagt das Häkchen nichts Neues.
                    seen={r.status === "done" ? undefined : r.status === "in_progress" || seen.has(r.id)}
                    thumbUrl={r.hasPhoto ? signPath(key, `/api/meldungen/fotos/${r.id}/vorschau`) : null}
                  >
                    {r.status !== "done" && (
                      <ReminderControl
                        reportId={r.id}
                        current={
                          reminderAt.has(r.id) ? formatRemindAt(reminderAt.get(r.id) as Date, now) : null
                        }
                      />
                    )}
                  </ReportCard>
                ))}
              </ul>
            )}
          </section>
        </div>
      </ContainerQuery>
    </Page>
  );
}
