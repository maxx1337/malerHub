import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { FilterTabs } from "@/components/filter-tabs";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { StatusChip } from "@/components/status-chip";
import { EmptyState } from "@/components/ui";
import { card, cardList } from "@/lib/card";
import { cn } from "@/lib/utils";
import { AddDriverButton, DriverMenu, SettingsForm } from "@/modules/license-check/components/manage-forms";
import { LICENSE_CLASSES, MODULE_ID } from "@/modules/license-check/domain";
import { managementData } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Fahrer und Einstellungen" };

export default async function DriversPage({
  searchParams,
}: {
  searchParams: Promise<{ ansicht?: string | string[] }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "license.manage")) return <NoAccess title="Fahrer und Einstellungen" />;
  await requireModule(ctx, MODULE_ID);
  const { people, drivers, settings } = await managementData(db(), ctx);
  const nameOf = new Map(people.map((p) => [p.id, p.displayName]));
  const driverIds = new Set(drivers.map((d) => d.userId));
  const view = (await searchParams).ansicht === "einstellungen" ? "einstellungen" : "fahrer";
  const choices = people.map((p) => ({
    id: p.id,
    label: `${p.displayName}${driverIds.has(p.id) ? " (eingetragen)" : ""}`,
  }));

  return (
    <Page
      title="Fahrer und Einstellungen"
      back={{ href: "/fuehrerschein", label: "Führerscheinkontrolle" }}
      action={view === "fahrer" && <AddDriverButton people={choices} classes={LICENSE_CLASSES} />}
    >
      <LiveRefresh topics={["license-check"]} />
      <FilterTabs
        label="Bereich"
        active={view}
        items={[
          { id: "fahrer", label: "Fahrer", href: "/fuehrerschein/fahrer", count: drivers.length },
          {
            id: "einstellungen",
            label: "Einstellungen",
            href: "/fuehrerschein/fahrer?ansicht=einstellungen",
          },
        ]}
      />
      {view === "fahrer" ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-2xl font-bold">Wer darf fahren?</h2>
          {drivers.length === 0 ? (
            <EmptyState title="Noch niemand eingetragen">
              Über „Fahrer eintragen“ legen Sie fest, wer Firmenwagen fährt.
            </EmptyState>
          ) : (
            <ul className={cardList} aria-label="Fahrer">
              {drivers.map((d) => {
                const name = nameOf.get(d.userId) ?? "Gesperrte Person";
                return (
                  <li key={d.userId} className="flex items-center justify-between gap-3 p-4">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-lg font-semibold">{name}</span>
                        {nameOf.has(d.userId) && <StatusChip tone="ok">Aktiv</StatusChip>}
                      </span>
                      <span className="text-base text-muted">
                        Nötige Klassen: {d.requiredClasses.join(", ")}
                      </span>
                    </div>
                    <DriverMenu
                      userId={d.userId}
                      name={name}
                      requiredClasses={d.requiredClasses}
                      people={choices}
                      classes={LICENSE_CLASSES}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <div className={cn(card, "p-4 md:p-6")}>
          <SettingsForm
            office={people.filter((p) => p.roleKey === "admin" || p.roleKey === "office")}
            responsibleUserId={settings.responsibleUserId}
            intervalMonths={settings.intervalMonths}
          />
        </div>
      )}
    </Page>
  );
}
