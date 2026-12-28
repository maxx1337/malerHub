import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { StatusChip } from "@/components/status-chip";
import { EmptyState } from "@/components/ui";
import { card, cardList } from "@/lib/card";
import { cn } from "@/lib/utils";
import {
  DriverForm,
  RemoveDriverButton,
  SettingsForm,
} from "@/modules/license-check/components/manage-forms";
import { LICENSE_CLASSES, MODULE_ID } from "@/modules/license-check/domain";
import { managementData } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Fahrer und Einstellungen" };

export default async function DriversPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "license.manage")) return <NoAccess title="Fahrer und Einstellungen" />;
  await requireModule(ctx, MODULE_ID);
  const { people, drivers, settings } = await managementData(db(), ctx);
  const nameOf = new Map(people.map((p) => [p.id, p.displayName]));
  const driverIds = new Set(drivers.map((d) => d.userId));

  return (
    <Page title="Fahrer und Einstellungen" back={{ href: "/fuehrerschein", label: "Führerscheinkontrolle" }}>
      <LiveRefresh topics={["license-check"]} />
      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold">Wer darf fahren?</h2>
        {drivers.length === 0 ? (
          <EmptyState title="Noch niemand eingetragen">
            Tragen Sie unten ein, wer Firmenwagen fährt.
          </EmptyState>
        ) : (
          <ul className={cardList} aria-label="Fahrer">
            {drivers.map((d) => {
              const name = nameOf.get(d.userId) ?? "Gesperrte Person";
              return (
                <li
                  key={d.userId}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-lg font-semibold">{name}</span>
                      {nameOf.has(d.userId) && <StatusChip tone="ok">Aktiv</StatusChip>}
                    </span>
                    <span className="text-base text-muted">
                      Nötige Klassen: {d.requiredClasses.join(", ")}
                    </span>
                  </div>
                  <RemoveDriverButton userId={d.userId} name={name} />
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold">Fahrer eintragen oder Klassen ändern</h2>
        <div className={cn(card, "p-4 md:p-6")}>
          <DriverForm
            people={people.map((p) => ({
              id: p.id,
              label: `${p.displayName}${driverIds.has(p.id) ? " (eingetragen)" : ""}`,
            }))}
            classes={LICENSE_CLASSES}
          />
        </div>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold">Einstellungen</h2>
        <div className={cn(card, "p-4 md:p-6")}>
          <SettingsForm
            office={people.filter((p) => p.roleKey === "admin" || p.roleKey === "office")}
            responsibleUserId={settings.responsibleUserId}
            intervalMonths={settings.intervalMonths}
          />
        </div>
      </section>
    </Page>
  );
}
