import { can } from "@malerhub/auth";
import { Archive, CircleCheck, PencilLine } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, RowTh, SortTh, Td } from "@/components/data-table";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, LinkButton } from "@/components/ui";
import { actionLink, cardList, cardRow } from "@/lib/card";
import { readSort, sortLink } from "@/lib/table-sort";
import { cn } from "@/lib/utils";
import { SectionNav } from "@/modules/training/components/section-nav";
import { listTopics, type TopicItem } from "@/modules/training/content";
import { intervalLabel, MODULE_ID } from "@/modules/training/domain";
import { sortTopics, TOPIC_SORTS } from "@/modules/training/view";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Themen der Unterweisungen" };

const BASE = "/unterweisungen/themen";
const people = (n: number) => (n === 1 ? "1 Person" : `${n} Personen`);

function TopicStatus({ topic }: { topic: TopicItem }) {
  if (topic.archived) {
    return (
      <StatusChip tone="neutral" icon={Archive}>
        archiviert
      </StatusChip>
    );
  }
  if (!topic.publishedAt) {
    return (
      <StatusChip tone="wait" icon={PencilLine}>
        Entwurf
      </StatusChip>
    );
  }
  return (
    <StatusChip tone="ok" icon={CircleCheck}>
      {topic.hasDraft ? "veröffentlicht, Entwurf offen" : "veröffentlicht"}
    </StatusChip>
  );
}

export default async function TopicsPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; ab?: string }>;
}) {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.manage")) return <NoAccess title="Themen" />;
  await requireModule(ctx, MODULE_ID);
  const sorting = readSort(await searchParams, TOPIC_SORTS, { sort: "thema", descending: false });
  const topics = sortTopics(await listTopics(db(), ctx), sorting);
  const col = (label: string, column: (typeof TOPIC_SORTS)[number]) => (
    <SortTh label={label} {...sortLink(BASE, {}, sorting, column)} />
  );
  return (
    <Page
      title="Themen"
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
      wide
      action={
        topics.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <LinkButton variant="secondary" href={`${BASE}/standard`} className="w-auto">
              Standardthemen
            </LinkButton>
            <LinkButton href={`${BASE}/neu`} className="w-auto">
              Neues Thema
            </LinkButton>
          </div>
        )
      }
    >
      <LiveRefresh topics={["training"]} />
      <SectionNav ctx={ctx} active="themen" />
      {topics.length === 0 ? (
        <EmptyState
          title="Noch kein Thema"
          action={
            <div className="flex flex-col gap-2 sm:flex-row">
              <LinkButton href={`${BASE}/standard`}>Standardthemen übernehmen</LinkButton>
              <LinkButton variant="secondary" href={`${BASE}/neu`}>
                Neues Thema
              </LinkButton>
            </div>
          }
        >
          Am schnellsten geht es mit den Standardthemen: Texte und Quizfragen sind fertig, Sie prüfen und
          veröffentlichen sie. Eigene Themen und Lernpakete gehen auch.
        </EmptyState>
      ) : (
        <>
          <ul className={cn(cardList, "xl:hidden")} aria-label="Themen">
            {topics.map((t) => (
              <li key={t.id}>
                <Link href={`${BASE}/${t.id}`} className={cardRow}>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-lg font-semibold wrap-anywhere">{t.title}</span>
                    <span className="text-base text-muted">
                      {people(t.people)} · {intervalLabel(t.intervalMonths)}
                    </span>
                    <TopicStatus topic={t} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <DataTable label="Themen (Tabelle)">
            <thead>
              <tr>
                {col("Thema", "thema")}
                {col("Stand", "stand")}
                {col("Wiederholen", "abstand")}
                {col("Personen", "personen")}
              </tr>
            </thead>
            <tbody>
              {topics.map((t) => (
                <tr key={t.id}>
                  <RowTh className="py-0 whitespace-normal">
                    <Link href={`${BASE}/${t.id}`} className={cn(actionLink, "text-base")}>
                      {t.title}
                    </Link>
                  </RowTh>
                  <Td>
                    <TopicStatus topic={t} />
                  </Td>
                  <Td className="whitespace-nowrap">{intervalLabel(t.intervalMonths)}</Td>
                  <Td className="tabular-nums">{t.people}</Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </>
      )}
    </Page>
  );
}
