import { can } from "@malerhub/auth";
import { Camera, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { EmptyState, LinkButton, Notice } from "@/components/ui";
import { ReminderControl } from "@/modules/reports/components/reminder-control";
import { ReportCard } from "@/modules/reports/components/report-card";
import { KIND_LABEL, MODULE_ID as REPORTS } from "@/modules/reports/domain";
import { formatRemindAt } from "@/modules/reports/reminders";
import { listSiteReports, myReminders } from "@/modules/reports/service";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { requireUser } from "@/server/session";
import { getSite } from "@/server/sites";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";

export const metadata: Metadata = { title: "Baustelle – MalerHub" };

const formatDate = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("de-DE") : null);

const tab = (active: boolean) =>
  `flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 px-2 text-center text-lg font-semibold ${active ? "border-accent bg-accent text-on-accent" : "border-line-strong"}`;

export default async function SitePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ansicht?: string | string[] }>;
}) {
  const { id } = await params;
  const { ctx } = await requireUser();
  const site = await getSite(db(), ctx, id);
  if (!site) notFound();
  const { ansicht } = await searchParams;
  const reportsOn = (await tenantModules(ctx)).includes(REPORTS);
  const view = reportsOn && ansicht === "fotos" ? "fotos" : "meldungen";
  const reportList = reportsOn ? await listSiteReports(db(), ctx, id) : [];
  const reminderAt = await myReminders(
    db(),
    ctx,
    reportList.map((r) => r.id),
  );
  const now = new Date();
  const withPhoto = reportList.filter((r) => r.hasPhoto);
  const key = signedUrlKey();

  const city = [site.postalCode, site.city].filter(Boolean).join(" ");
  const address = [site.street, city].filter(Boolean).join(", ");
  const destination = site.street ? address : "";
  const from = formatDate(site.startDate);
  const to = formatDate(site.endDate);
  const period = from && to ? `${from} bis ${to}` : from ? `ab ${from}` : to ? `bis ${to}` : null;
  const reportsHref = `/meldungen/neu?baustelle=${site.id}`;

  return (
    <Page title={`${site.number} ${site.name}`} back={{ href: "/baustellen", label: "Baustellen" }} wide>
      {reportsOn && <LiveRefresh topics={["reports"]} />}
      <section
        aria-label="Angaben zur Baustelle"
        className="flex flex-col gap-3 rounded-xl border-2 border-line p-4"
      >
        {!site.active && <p className="text-base font-semibold">Abgeschlossen</p>}
        {address ? (
          <p className="flex items-start gap-2 text-lg">
            <MapPin aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted" />
            <span>{address}</span>
          </p>
        ) : null}
        {site.customerName && <p className="text-base text-muted">Kunde: {site.customerName}</p>}
        {period && <p className="text-base text-muted">Zeitraum: {period}</p>}
        {destination ? (
          <LinkButton
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`}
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

      {reportsOn && (
        <>
          <LinkButton href={reportsHref} variant="secondary" className="xl:w-auto xl:self-start">
            Meldung zu dieser Baustelle
          </LinkButton>
          <nav className="flex gap-2" aria-label="Ansicht">
            <Link
              href={`/baustellen/${site.id}`}
              className={tab(view === "meldungen")}
              aria-current={view === "meldungen" ? "page" : undefined}
            >
              Meldungen ({reportList.length})
            </Link>
            <Link
              href={`/baustellen/${site.id}?ansicht=fotos`}
              className={tab(view === "fotos")}
              aria-current={view === "fotos" ? "page" : undefined}
            >
              Fotos ({withPhoto.length})
            </Link>
          </nav>
          {view === "meldungen" &&
            (reportList.length === 0 ? (
              <EmptyState title="Noch keine Meldungen zu dieser Baustelle">
                Mangel, Behinderung oder fehlendes Material? Über den Knopf oben melden.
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
                        className="aspect-square w-full rounded-xl border-2 border-line object-cover"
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
