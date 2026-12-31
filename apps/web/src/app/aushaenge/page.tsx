import { can } from "@malerhub/auth";
import { BellRing, Megaphone, Pin, Plus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FormattedText } from "@/components/formatted-text";
import { IconTile } from "@/components/icon-tile";
import { InboxSeen } from "@/components/inbox-seen";
import { ContainerQuery, cardGrid } from "@/components/list-detail";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { ReadReceipt } from "@/components/read-receipt";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, LinkButton } from "@/components/ui";
import { actionLink, card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { AnnouncementPhoto } from "@/modules/announcements/components/announcement-photo";
import { MODULE_ID, photoPath } from "@/modules/announcements/domain";
import { listAnnouncements } from "@/modules/announcements/service";
import { db, jobsDb } from "@/server/db";
import { requireModule } from "@/server/modules";
import { type AnnouncementReads, announcementReads } from "@/server/read-receipts";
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
  const mayManage = can(ctx, "announcements.manage");
  const [list, reads] = await Promise.all([
    listAnnouncements(db(), ctx),
    mayManage ? announcementReads(jobsDb(), ctx) : null,
  ]);
  const pinned = list.filter((a) => a.pinned);
  const others = list.filter((a) => !a.pinned);
  return (
    <Page
      title="Aushänge"
      back={{ href: "/", label: "Start" }}
      wide
      action={
        mayManage && (
          <LinkButton href="/aushaenge/neu" className="md:w-auto">
            <Plus aria-hidden="true" className="size-6 shrink-0" />
            Neuer Aushang
          </LinkButton>
        )
      }
    >
      <LiveRefresh topics={["announcements"]} />
      <InboxSeen
        inbox="announcements"
        path="/aushaenge"
        shown={list.map((a) => `${a.id}:${a.revision}`).join()}
      />
      {list.length === 0 ? (
        <EmptyState title="Keine Aushänge">
          {mayManage
            ? "Hier informieren Sie alle im Betrieb, zum Beispiel über Betriebsurlaub oder neue Regeln."
            : "Hier erscheinen Infos vom Büro für alle, zum Beispiel Betriebsurlaub oder neue Regeln."}
        </EmptyState>
      ) : (
        <ContainerQuery className="flex flex-col gap-8">
          {pinned.length === 0 ? (
            <AnnouncementList
              label="Aushänge"
              items={others}
              reads={reads}
              mayManage={mayManage}
              heading="h2"
            />
          ) : (
            <>
              <Group id="angeheftet" title="Angeheftet">
                <AnnouncementList
                  label="Angeheftete Aushänge"
                  items={pinned}
                  reads={reads}
                  mayManage={mayManage}
                  heading="h3"
                />
              </Group>
              {others.length > 0 && (
                <Group id="weitere" title="Weitere Aushänge">
                  <AnnouncementList
                    label="Weitere Aushänge"
                    items={others}
                    reads={reads}
                    mayManage={mayManage}
                    heading="h3"
                  />
                </Group>
              )}
            </>
          )}
        </ContainerQuery>
      )}
    </Page>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-2xl font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Seen({ seen, total }: { seen: number; total: number }) {
  return (
    <ReadReceipt
      state={seen === 0 ? "sent" : seen < total ? "partly" : "seen"}
      label={`Von ${seen} von ${total} Personen gesehen`}
    >
      {seen}/{total}
    </ReadReceipt>
  );
}

/** Karten einer Zeile sind gleich hoch, damit bei unterschiedlich langen Texten keine Lücken bleiben. */
function AnnouncementList({
  label,
  items,
  reads,
  mayManage,
  heading: Title,
}: {
  label: string;
  items: Awaited<ReturnType<typeof listAnnouncements>>;
  /** Nur für Personen, die Aushänge schreiben: wie viele sie gesehen haben (keine Namen). */
  reads: AnnouncementReads | null;
  mayManage: boolean;
  heading: "h2" | "h3";
}) {
  return (
    <ul aria-label={label} className={cn(cardGrid, "items-stretch")}>
      {items.map((a) => (
        <li key={a.id}>
          <article
            aria-labelledby={`aushang-${a.id}`}
            className={cn(card, "flex h-full flex-col gap-3 p-4 md:p-6", a.pinned && "border-accent")}
          >
            <div className="flex items-start gap-3">
              <IconTile icon={Megaphone} tone="accent" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Title id={`aushang-${a.id}`} className="text-xl font-bold break-words">
                  {a.title}
                </Title>
                <p className="flex flex-wrap gap-x-3 text-base text-muted">
                  <span>{day.format(a.createdAt)}</span>
                  <span>{a.expiresOn ? `gilt bis ${isoDay(a.expiresOn)}` : "gilt unbefristet"}</span>
                  <span className="inline-flex items-center gap-1">
                    <Users aria-hidden="true" className="size-4" />
                    Alle im Betrieb
                  </span>
                  {reads && <Seen seen={reads.seen.get(a.id) ?? 0} total={reads.total} />}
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
            <FormattedText text={a.body} headingLevel={Title === "h2" ? "h3" : "h4"} />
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
                className={cn(actionLink, "mt-auto")}
              >
                Bearbeiten
              </Link>
            )}
          </article>
        </li>
      ))}
    </ul>
  );
}
