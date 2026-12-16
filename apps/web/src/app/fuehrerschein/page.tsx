import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { MyCheck } from "@/modules/license-check/components/my-check";
import { MODULE_ID } from "@/modules/license-check/domain";
import { myCheck } from "@/modules/license-check/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { NavLink } from "../nav-link";

export const metadata: Metadata = { title: "Führerscheinkontrolle – MalerHub" };

export default async function LicenseCheckPage() {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const mine = await myCheck(db(), ctx);
  const mayView = can(ctx, "license.view");

  return (
    <Page title="Führerscheinkontrolle">
      <LiveRefresh topics={["license-check"]} />
      <Link href="/" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      {mine ? (
        <MyCheck
          ownerId={ctx.userId}
          check={mine.check}
          latestApproved={mine.latestApproved}
          expiresSoon={mine.expiresSoon}
        />
      ) : (
        !mayView && <p className="text-lg">Sie sind nicht als Fahrerin oder Fahrer eingetragen.</p>
      )}
      {mayView && (
        <nav className="flex flex-col gap-3" aria-label="Büro">
          <h2 className="text-2xl font-bold">Büro</h2>
          <NavLink href="/fuehrerschein/uebersicht">Übersicht aller Fahrer</NavLink>
          {can(ctx, "license.manage") && (
            <NavLink href="/fuehrerschein/fahrer">Fahrer, Klassen und Einstellungen</NavLink>
          )}
        </nav>
      )}
    </Page>
  );
}
