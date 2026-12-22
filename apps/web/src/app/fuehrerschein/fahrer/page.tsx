import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { card } from "@/lib/card";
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

export const metadata: Metadata = { title: "Fahrer und Einstellungen – MalerHub" };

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
        {drivers.length === 0 && <p className="text-lg">Noch niemand eingetragen.</p>}
        <ul className="flex flex-col gap-3" aria-label="Fahrer">
          {drivers.map((d) => (
            <li key={d.userId} className={cn(card, "flex flex-col gap-2 p-4")}>
              <span className="text-lg font-semibold">{nameOf.get(d.userId) ?? "Gesperrte Person"}</span>
              <span className="text-base text-muted">Klassen: {d.requiredClasses.join(", ")}</span>
              <RemoveDriverButton userId={d.userId} name={nameOf.get(d.userId) ?? ""} />
            </li>
          ))}
        </ul>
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
