import { can } from "@malerhub/auth";
import { Pin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { InboxSeen } from "@/components/inbox-seen";
import { ContainerQuery, cardGrid } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { EmptyState, LinkButton } from "@/components/ui";
import { MODULE_ID } from "@/modules/announcements/domain";
import { listAnnouncements } from "@/modules/announcements/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Aushänge – MalerHub" };

const day = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });
const isoDay = (d: string) => day.format(new Date(`${d}T12:00:00Z`));

/** Aushänge vom Büro für alle im Betrieb. Ansehen setzt „neu“ für diese Person zurück. */
export default async function AnnouncementsPage() {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const list = await listAnnouncements(db(), ctx);
  const mayManage = can(ctx, "announcements.manage");
  return (
    <Page title="Aushänge" back={{ href: "/", label: "Start" }} wide>
      <LiveRefresh topics={["announcements"]} />
      <InboxSeen inbox="announcements" path="/aushaenge" />
      {mayManage && (
        <LinkButton href="/aushaenge/neu" className="md:w-auto md:self-start">
          Neuer Aushang
        </LinkButton>
      )}
      {list.length === 0 ? (
        <EmptyState title="Keine Aushänge">
          {mayManage
            ? "Hier informieren Sie alle im Betrieb, zum Beispiel über Betriebsurlaub oder neue Regeln."
            : "Hier erscheinen Infos vom Büro für alle, zum Beispiel Betriebsurlaub oder neue Regeln."}
        </EmptyState>
      ) : (
        <ContainerQuery>
          <ul aria-label="Aushänge" className={cardGrid}>
            {list.map((a) => (
              <li key={a.id}>
                <article
                  aria-labelledby={`aushang-${a.id}`}
                  className="flex flex-col gap-2 rounded-xl border-2 border-line p-4"
                >
                  <div className="flex flex-wrap items-center gap-2 text-base text-muted">
                    {a.pinned && (
                      <span className="inline-flex items-center gap-1 font-semibold text-fg">
                        <Pin aria-hidden="true" className="size-4" />
                        Angeheftet
                      </span>
                    )}
                    {a.isNew && (
                      <span className="rounded-full bg-accent px-2 text-sm font-semibold text-on-accent">
                        Neu
                      </span>
                    )}
                    <span>{day.format(a.createdAt)}</span>
                    {a.expiresOn && <span>gilt bis {isoDay(a.expiresOn)}</span>}
                  </div>
                  <h2 id={`aushang-${a.id}`} className="text-xl font-bold">
                    {a.title}
                  </h2>
                  <p className="whitespace-pre-line text-lg">{a.body}</p>
                  {mayManage && (
                    <Link
                      href={`/aushaenge/${a.id}`}
                      aria-label={`Bearbeiten: ${a.title}`}
                      className="self-start py-2 text-base font-semibold text-accent underline underline-offset-4"
                    >
                      Bearbeiten
                    </Link>
                  )}
                </article>
              </li>
            ))}
          </ul>
        </ContainerQuery>
      )}
    </Page>
  );
}
