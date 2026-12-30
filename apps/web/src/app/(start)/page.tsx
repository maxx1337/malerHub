import { can } from "@malerhub/auth";
import { Plus } from "lucide-react";
import { InstallBanner } from "@/components/install-guide";
import { LiveRefresh } from "@/components/live-refresh";
import { TodaySites } from "@/components/my-assignments";
import { Page } from "@/components/page";
import { PushPrompt } from "@/components/push-prompt";
import { TodayList } from "@/components/today-list";
import { LinkButton } from "@/components/ui";
import { OfflineSnapshot } from "@/modules/reports/components/offline-snapshot";
import { MODULE_ID as REPORTS_MODULE } from "@/modules/reports/domain";
import { firstNameOf } from "@/modules/reports/offline-store";
import { siteOptions } from "@/modules/reports/service";
import { todayLabel } from "@/modules/today";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { loadMyWeek } from "@/server/my-sites";
import { vapidPublicKey } from "@/server/push";
import { requireUser } from "@/server/session";
import { todayTasks } from "@/server/today";

/**
 * Start = „Heute“ (docs/design.md, Regel 3): die schnellste Aktion, die heutigen Baustellen und was
 * diese Person jetzt tun sollte, je Rolle. Alle übrigen Bereiche stehen in der Navigation.
 */
export default async function Home() {
  const { ctx, displayName } = await requireUser();
  const modules = await tenantModules(ctx);
  const reportsOn = modules.includes(REPORTS_MODULE);
  const [tasks, week, siteList] = await Promise.all([
    todayTasks(db(), ctx, modules),
    loadMyWeek(db(), ctx, 1),
    // Damit „Meldung“ bei der Baustelle auch auf einem frisch eingerichteten Handy ohne Netz geht (ADR 0026).
    reportsOn && can(ctx, "sites.view") ? siteOptions(db(), ctx) : null,
  ]);
  return (
    <Page
      title="Heute"
      subtitle={todayLabel()}
      wide
      action={
        reportsOn && (
          <LinkButton href="/meldungen" className="mt-2 md:mt-0 md:w-auto">
            <Plus aria-hidden="true" className="size-6" />
            Meldung erfassen
          </LinkButton>
        )
      }
    >
      <LiveRefresh topics={["reports", "license-check", "training"]} />
      <InstallBanner />
      <PushPrompt ownerId={ctx.userId} vapidPublicKey={vapidPublicKey()} />
      {siteList && (
        <OfflineSnapshot ownerId={ctx.userId} firstName={firstNameOf(displayName)} sites={siteList} />
      )}
      <TodaySites week={week} reportsOn={reportsOn} />
      <TodayList tasks={tasks} />
    </Page>
  );
}
