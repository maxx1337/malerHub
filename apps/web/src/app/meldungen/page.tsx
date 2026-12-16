import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { OfflineSnapshot } from "@/modules/reports/components/offline-snapshot";
import { ReportCard } from "@/modules/reports/components/report-card";
import { ReportForm } from "@/modules/reports/components/report-form";
import { MODULE_ID } from "@/modules/reports/domain";
import { firstNameOf } from "@/modules/reports/offline-store";
import { myReports, siteOptions } from "@/modules/reports/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";
import { NavLink } from "../nav-link";

export const metadata: Metadata = { title: "Meldungen – MalerHub" };

export default async function ReportsPage() {
  const { ctx, displayName } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const [sites, mine] = await Promise.all([siteOptions(db(), ctx), myReports(db(), ctx)]);
  const key = signedUrlKey();

  return (
    <Page title="Meldungen">
      <LiveRefresh topics={["reports"]} />
      <Link href="/" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      {can(ctx, "reports.view") && (
        <nav className="flex flex-col gap-3" aria-label="Büro">
          <NavLink href="/meldungen/alle">Alle Meldungen ansehen</NavLink>
        </nav>
      )}
      <OfflineSnapshot ownerId={ctx.userId} firstName={firstNameOf(displayName)} sites={sites} />
      <ReportForm ownerId={ctx.userId} sites={sites} />
      <section className="flex flex-col gap-3" aria-labelledby="meine">
        <h2 id="meine" className="text-2xl font-bold">
          Meine Meldungen
        </h2>
        {mine.length === 0 ? (
          <p className="text-lg">Noch keine Meldungen.</p>
        ) : (
          <ul className="flex flex-col gap-3" aria-label="Meine Meldungen">
            {mine.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                photoUrl={r.hasPhoto ? signPath(key, `/api/meldungen/fotos/${r.id}`) : null}
              />
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}
