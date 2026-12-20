import { can } from "@malerhub/auth";
import { NavLink } from "@/app/nav-link";
import { SignOutButton } from "@/app/sign-out-button";
import { InstallBanner } from "@/components/install-guide";
import { LiveRefresh } from "@/components/live-refresh";
import { TodaySites } from "@/components/my-assignments";
import { Page } from "@/components/page";
import { TodayList } from "@/components/today-list";
import { LinkButton } from "@/components/ui";
import { OfflineSnapshot } from "@/modules/reports/components/offline-snapshot";
import { MODULE_ID as REPORTS_MODULE } from "@/modules/reports/domain";
import { firstNameOf } from "@/modules/reports/offline-store";
import { siteOptions } from "@/modules/reports/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { loadMyWeek } from "@/server/my-sites";
import { navItems } from "@/server/nav";
import { requireUser } from "@/server/session";
import { todayTasks } from "@/server/today";

const dayFormat = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Europe/Berlin",
});

/**
 * Start = „Heute“ (docs/design.md, Regel 3): was diese Person jetzt tun sollte, je Rolle. Darunter
 * die schnellste Aktion und am Handy alle Bereiche (ab Tablet stehen sie in der Navigation).
 */
export default async function Home() {
  const { ctx, displayName } = await requireUser();
  const [items, modules] = await Promise.all([navItems(ctx), tenantModules(ctx)]);
  const reportsOn = modules.includes(REPORTS_MODULE);
  const [tasks, week, siteList] = await Promise.all([
    todayTasks(db(), ctx, modules),
    loadMyWeek(db(), ctx, 1),
    // Damit „Meldung“ bei der Baustelle auch auf einem frisch eingerichteten Handy ohne Netz geht (ADR 0026).
    reportsOn && can(ctx, "sites.view") ? siteOptions(db(), ctx) : null,
  ]);
  return (
    <Page title="Heute">
      <LiveRefresh topics={["reports", "license-check"]} />
      <p className="-mt-4 text-xl">
        Hallo <strong>{displayName}</strong>!{" "}
        <span className="text-muted">{dayFormat.format(new Date())}</span>
      </p>
      <InstallBanner />
      {siteList && (
        <OfflineSnapshot ownerId={ctx.userId} firstName={firstNameOf(displayName)} sites={siteList} />
      )}
      <TodaySites week={week} reportsOn={reportsOn} />
      <TodayList tasks={tasks} />
      {modules.includes(REPORTS_MODULE) && (
        <LinkButton href="/meldungen" variant="secondary" className="md:w-auto md:self-start">
          Meldung erfassen
        </LinkButton>
      )}
      <div className="flex flex-col gap-3 md:hidden">
        <h2 id="bereiche" className="text-lg font-semibold text-muted">
          Alle Bereiche
        </h2>
        <nav className="flex flex-col gap-3" aria-labelledby="bereiche">
          {items.map((i) => (
            <NavLink key={i.href} href={i.href}>
              {i.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="mt-auto md:hidden">
        <SignOutButton />
      </div>
    </Page>
  );
}
