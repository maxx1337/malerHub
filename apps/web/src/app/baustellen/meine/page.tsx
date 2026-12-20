import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { WeekDays } from "@/components/my-assignments";
import { NoAccess, Page } from "@/components/page";
import { EmptyState, LinkButton, Notice } from "@/components/ui";
import { OfflineSnapshot } from "@/modules/reports/components/offline-snapshot";
import { MODULE_ID as REPORTS_MODULE } from "@/modules/reports/domain";
import { firstNameOf } from "@/modules/reports/offline-store";
import { siteOptions } from "@/modules/reports/service";
import { groupByDay } from "@/modules/site-plan";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { loadMyWeek, WEEK_DAYS } from "@/server/my-sites";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Meine Woche – MalerHub" };

/** „Meine Woche“: auf welcher Baustelle bin ich heute und in den nächsten Tagen eingeteilt (ADR 0032). */
export default async function MyWeekPage() {
  const { ctx, displayName } = await requireUser();
  if (!can(ctx, "sites.view")) return <NoAccess title="Meine Woche" />;
  const week = await loadMyWeek(db(), ctx);
  const reportsOn = (await tenantModules(ctx)).includes(REPORTS_MODULE);
  const siteList = reportsOn ? await siteOptions(db(), ctx) : null;

  return (
    <Page title="Meine Woche" back={{ href: "/baustellen", label: "Baustellen" }} wide>
      {siteList && (
        <OfflineSnapshot ownerId={ctx.userId} firstName={firstNameOf(displayName)} sites={siteList} />
      )}
      {week.status === "unlinked" && (
        <Notice tone="warning">
          Ihr Konto ist noch keinem WinWorker-Mitarbeiter zugeordnet. Bitte im Büro melden.
        </Notice>
      )}
      {week.status === "error" && (
        <Notice tone="error">Die Einteilung konnte nicht geladen werden. Bitte die Seite neu laden.</Notice>
      )}
      {week.status === "ok" &&
        (week.assignments.length === 0 ? (
          <EmptyState
            title="Keine Einteilung in den nächsten Tagen"
            action={
              <LinkButton href="/baustellen" variant="secondary">
                Alle Baustellen
              </LinkButton>
            }
          >
            Sobald das Büro Sie auf einer Baustelle einplant, steht sie hier. Der Stand kommt aus WinWorker.
          </EmptyState>
        ) : (
          <>
            <p className="text-lg text-muted">Einteilung für die nächsten {WEEK_DAYS} Tage.</p>
            <WeekDays
              groups={groupByDay(week.assignments, week.range)}
              today={week.range.from}
              reportsOn={reportsOn}
            />
          </>
        ))}
    </Page>
  );
}
