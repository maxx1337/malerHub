import { can } from "@malerhub/auth";
import { CalendarDays, Camera, HardHat, type LucideIcon, MapPin, Phone, Plus, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FilterTabs } from "@/components/filter-tabs";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { EmptyState, LinkButton, Notice } from "@/components/ui";
import { card, cardList } from "@/lib/card";
import { cn } from "@/lib/utils";
import { OfflineSnapshot } from "@/modules/reports/components/offline-snapshot";
import { ReminderControl } from "@/modules/reports/components/reminder-control";
import { ReportCard } from "@/modules/reports/components/report-card";
import { KIND_LABEL, MODULE_ID as REPORTS } from "@/modules/reports/domain";
import { firstNameOf } from "@/modules/reports/offline-store";
import { formatRemindAt } from "@/modules/reports/reminders";
import { listSiteReports, myReminders, siteOptions } from "@/modules/reports/service";
import {
  formatQuantity,
  groupByTitle,
  missingMaterialHref,
  navigationUrl,
  telHref,
} from "@/modules/site-plan";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { requireUser } from "@/server/session";
import { siteContactsFor, siteItemsFor, siteMaterialsFor } from "@/server/site-plan";
import { getSite } from "@/server/sites";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";
import { SiteStatus } from "../site-list";

export const metadata: Metadata = { title: "Baustelle" };

const formatDate = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("de-DE") : null);

type View = "meldungen" | "fotos" | "leistungen" | "material";
const VIEW_LABEL: Record<View, string> = {
  meldungen: "Meldungen",
  fotos: "Fotos",
  leistungen: "Leistungen",
  material: "Material",
};

export default async function SitePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ansicht?: string | string[] }>;
}) {
  const { id } = await params;
  const { ctx, displayName } = await requireUser();
  const site = await getSite(db(), ctx, id);
  if (!site) notFound();
  const { ansicht } = await searchParams;
  const reportsOn = (await tenantModules(ctx)).includes(REPORTS);
  // Damit „Meldung“ und „Fehlt“ auch auf einem frisch eingerichteten Handy ohne Netz gehen (ADR 0026).
  const siteList = reportsOn ? await siteOptions(db(), ctx) : null;
  const [contacts, items, materials] = await Promise.all([
    siteContactsFor(db(), ctx, id),
    siteItemsFor(db(), ctx, id),
    siteMaterialsFor(db(), ctx, id),
  ]);
  // Reiter nur mit Inhalt: Meldungen und Fotos mit dem Modul, Leistungen und Material mit Daten aus WinWorker.
  const views: View[] = [
    ...(reportsOn ? (["meldungen", "fotos"] as const) : []),
    ...(items.length > 0 ? (["leistungen"] as const) : []),
    ...(materials.length > 0 ? (["material"] as const) : []),
  ];
  const view = views.find((v) => v === (typeof ansicht === "string" ? ansicht : "")) ?? views[0];
  const reportList = reportsOn ? await listSiteReports(db(), ctx, id) : [];
  const reminderAt = await myReminders(
    db(),
    ctx,
    reportList.map((r) => r.id),
  );
  const now = new Date();
  const withPhoto = reportList.filter((r) => r.hasPhoto);
  const counts: Record<View, number> = {
    meldungen: reportList.length,
    fotos: withPhoto.length,
    leistungen: items.length,
    material: materials.length,
  };
  const key = signedUrlKey();

  const city = [site.postalCode, site.city].filter(Boolean).join(" ");
  const address = [site.street, city].filter(Boolean).join(", ");
  const navigation = navigationUrl(site);
  const from = formatDate(site.startDate);
  const to = formatDate(site.endDate);
  const period = from && to ? `${from} bis ${to}` : from ? `ab ${from}` : to ? `bis ${to}` : null;
  const reportsHref = `/meldungen/neu?baustelle=${site.id}`;

  return (
    <Page
      title={`${site.number} ${site.name}`}
      back={{ href: "/baustellen", label: "Baustellen", remember: true }}
      wide
      action={
        reportsOn && (
          <LinkButton href={reportsHref} className="md:w-auto">
            <Plus aria-hidden="true" className="size-6 shrink-0" />
            Meldung erfassen
          </LinkButton>
        )
      }
    >
      {reportsOn && <LiveRefresh topics={["reports"]} />}
      {siteList && (
        <OfflineSnapshot ownerId={ctx.userId} firstName={firstNameOf(displayName)} sites={siteList} />
      )}
      <section aria-label="Angaben zur Baustelle" className={cn(card, "flex flex-col gap-3 p-4 md:p-6")}>
        <dl className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Fact icon={MapPin} label="Anschrift">
            {address || (site.addressHidden ? "Beim Büro erfragen" : "Adresse fehlt")}
          </Fact>
          <Fact icon={CalendarDays} label="Zeitraum">
            {period ?? "Kein Zeitraum"}
          </Fact>
          <Fact icon={HardHat} label="Status">
            <SiteStatus active={site.active} />
          </Fact>
          {site.customerName && (
            <Fact icon={UserRound} label="Kunde">
              {site.customerName}
            </Fact>
          )}
        </dl>
        {navigation ? (
          <LinkButton
            href={navigation}
            variant="secondary"
            target="_blank"
            rel="noopener noreferrer"
            className="sm:w-auto sm:self-start"
          >
            Navigation starten
          </LinkButton>
        ) : site.addressHidden ? (
          <Notice>
            Die genaue Adresse bekommen Sie vom Büro. Hier steht nur der Ort{city ? `: ${city}` : ""}.
          </Notice>
        ) : (
          <Notice tone="warning">Adresse fehlt. Bitte im Büro im Projekt eintragen lassen.</Notice>
        )}
      </section>

      {contacts.length > 0 && (
        <section aria-labelledby="ansprechpartner" className={cn(card, "flex flex-col gap-3 p-4 md:p-6")}>
          <h2 id="ansprechpartner" className="text-xl font-bold">
            Ansprechpartner
          </h2>
          <ul className="flex flex-col gap-3">
            {contacts.map((c) => {
              const tel = c.phone ? telHref(c.phone) : null;
              return (
                <li key={c.id} className="flex flex-col gap-1">
                  <span className="text-lg font-semibold">{c.name}</span>
                  {c.phone &&
                    (tel ? (
                      <a
                        href={tel}
                        className="-ml-2 flex min-h-12 w-fit items-center gap-2 rounded-xl px-2 text-lg font-semibold text-accent underline hover:bg-accent-subtle focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        <Phone aria-hidden="true" className="size-5 shrink-0" />
                        <span>
                          <span className="sr-only">Anrufen: </span>
                          {c.phone}
                        </span>
                      </a>
                    ) : (
                      <span className="text-lg">{c.phone}</span>
                    ))}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {views.length > 1 && (
        <FilterTabs
          label="Ansicht"
          active={view ?? ""}
          items={views.map((v) => ({
            id: v,
            label: VIEW_LABEL[v],
            count: counts[v],
            href: v === views[0] ? `/baustellen/${site.id}` : `/baustellen/${site.id}?ansicht=${v}`,
          }))}
        />
      )}
      {view === "leistungen" && (
        <section aria-label="Leistungen" className="flex flex-col gap-5">
          {groupByTitle(items).map((group) => (
            <div key={group.items[0]?.id} className="flex flex-col gap-2">
              {group.title && <h2 className="text-xl font-bold">{group.title}</h2>}
              <ul className={cardList}>
                {group.items.map((item) => {
                  const amount = formatQuantity(item.quantity, item.unit);
                  return (
                    <li key={item.id} className="flex items-start justify-between gap-4 p-4">
                      <span className="min-w-0 text-lg">
                        <span className="text-base text-muted">{item.position} </span>
                        {item.shortText}
                      </span>
                      {amount && <span className="shrink-0 text-lg font-semibold">{amount}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}
      {view === "material" && (
        <ul className={cardList} aria-label="Material">
          {materials.map((m) => {
            const amount = formatQuantity(m.quantity, m.unit);
            return (
              <li key={m.id} className="flex items-center justify-between gap-3 p-4">
                <span className="flex min-w-0 flex-col">
                  <span className="text-lg font-semibold">{m.name}</span>
                  {amount && <span className="text-base text-muted">{amount}</span>}
                </span>
                {reportsOn && (
                  <LinkButton
                    href={missingMaterialHref(site.id, m.name)}
                    variant="secondary"
                    aria-label={`Fehlt melden: ${m.name}`}
                    className="w-auto shrink-0"
                  >
                    Fehlt
                  </LinkButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {reportsOn && (
        <>
          {view === "meldungen" &&
            (reportList.length === 0 ? (
              <EmptyState title="Noch keine Meldungen zu dieser Baustelle">
                Mangel, Behinderung oder fehlendes Material? Oben auf „Meldung erfassen“ tippen.
              </EmptyState>
            ) : (
              <ul className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2" aria-label="Meldungen">
                {reportList.map((r) => (
                  <ReportCard
                    key={r.id}
                    report={r}
                    reporterName={can(ctx, "reports.view") ? r.reporterName : undefined}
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
            ))}
          {view === "fotos" &&
            (withPhoto.length === 0 ? (
              <EmptyState title="Noch keine Fotos">
                Fotos erscheinen hier, sobald eine Meldung zu dieser Baustelle ein Foto hat.
              </EmptyState>
            ) : (
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="Fotos">
                {withPhoto.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/meldungen/foto/${r.id}`}
                      className="flex flex-col gap-1 rounded-xl"
                      aria-label={`Foto zur Meldung ansehen: ${KIND_LABEL[r.kind]}`}
                    >
                      {/* Bewusst nicht „lazy“: Die URL gilt nur 120 s, später nachgeladene Bilder wären abgelaufen. */}
                      {/* biome-ignore lint/performance/noImgElement: kurzlebige signierte URL, darf nicht optimiert/gecacht werden */}
                      <img
                        src={signPath(key, `/api/meldungen/fotos/${r.id}/vorschau`)}
                        alt=""
                        className="aspect-square w-full rounded-xl border border-line object-cover"
                      />
                      <span className="flex items-center gap-1 text-base text-muted">
                        <Camera aria-hidden="true" className="size-4" />
                        {r.createdAt.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}
    </Page>
  );
}

/** Eckdatum der Baustelle: Icon, Bezeichnung, Wert. */
function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent" />
      <div className="flex min-w-0 flex-col gap-1">
        <dt className="text-base text-muted">{label}</dt>
        <dd className="text-lg font-semibold wrap-anywhere">{children}</dd>
      </div>
    </div>
  );
}
