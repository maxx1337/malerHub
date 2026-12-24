import { can } from "@malerhub/auth";
import { BellRing, Megaphone, Pin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FormattedText } from "@/components/formatted-text";
import { IconTile } from "@/components/icon-tile";
import { InboxSeen } from "@/components/inbox-seen";
import { ContainerQuery, cardGrid } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, LinkButton } from "@/components/ui";
import { actionLink, card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { AnnouncementPhoto } from "@/modules/announcements/components/announcement-photo";
import { MODULE_ID, photoPath } from "@/modules/announcements/domain";
import { listAnnouncements } from "@/modules/announcements/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";
import { signedUrlKey } from "@/server/storage";
import { signPath } from "@/server/storage/signed-url";
import { photoUrlAction } from "./actions";

export const metadata: Metadata = { title: "Aushänge" };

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
                  className={cn(card, "flex flex-col gap-3 p-4 md:p-6", a.pinned && "border-accent")}
                >
                  <div className="flex items-start gap-3">
                    <IconTile icon={Megaphone} tone="accent" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <h2 id={`aushang-${a.id}`} className="text-xl font-bold break-words">
                        {a.title}
                      </h2>
                      <p className="flex flex-wrap gap-x-3 text-base text-muted">
                        <span>{day.format(a.createdAt)}</span>
                        {a.expiresOn && <span>gilt bis {isoDay(a.expiresOn)}</span>}
                      </p>
                    </div>
                  </div>
                  {(a.pinned || a.isNew) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {a.pinned && (
                        <StatusChip tone="neutral" icon={Pin}>
                          Angeheftet
                        </StatusChip>
                      )}
                      {a.isNew && (
                        <StatusChip tone="info" icon={BellRing}>
                          Neu
                        </StatusChip>
                      )}
                    </div>
                  )}
                  <FormattedText text={a.body} />
                  {a.photo && (
                    <AnnouncementPhoto
                      key={a.photo.id}
                      photo={a.photo}
                      thumbUrl={signPath(signedUrlKey(), photoPath(a.photo.id, "thumb"))}
                      title={a.title}
                      urlAction={photoUrlAction}
                    />
                  )}
                  {mayManage && (
                    <Link
                      href={`/aushaenge/${a.id}`}
                      aria-label={`Bearbeiten: ${a.title}`}
                      className={actionLink}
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
