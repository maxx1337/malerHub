import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { EmptyState } from "@/components/ui";
import { cardList } from "@/lib/card";
import { WithdrawTalkButton } from "@/modules/training/components/entry-actions";
import { TalkForm } from "@/modules/training/components/people-forms";
import { SectionNav } from "@/modules/training/components/section-nav";
import { addMonths, formatDay, MODULE_ID, today } from "@/modules/training/domain";
import type { TrainingRow } from "@/modules/training/queries";
import { talkCandidates } from "@/modules/training/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Gespräche zur Unterweisung" };

/** Gespräche bestätigen, je Thema für eine oder mehrere Personen. Wer schon bestanden hat, steht oben. */
export default async function TalksPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.instruct")) return <NoAccess title="Gespräche" />;
  await requireModule(ctx, MODULE_ID);
  const rows = await talkCandidates(db(), ctx);
  const topics = new Map<string, { title: string; open: TrainingRow[]; confirmed: TrainingRow[] }>();
  for (const row of rows) {
    const topic = topics.get(row.topicId) ?? { title: row.title, open: [], confirmed: [] };
    (row.talk ? topic.confirmed : topic.open).push(row);
    topics.set(row.topicId, topic);
  }
  const waiting = (t: { open: TrainingRow[] }) => t.open.filter((r) => r.state === "talk").length;
  const sorted = [...topics].sort(
    ([, a], [, b]) => waiting(b) - waiting(a) || a.title.localeCompare(b.title),
  );
  const day = today();
  return (
    <Page title="Gespräche" back={{ href: "/unterweisungen", label: "Unterweisungen" }}>
      <LiveRefresh topics={["training"]} />
      <SectionNav ctx={ctx} active="gespraech" />
      {sorted.length === 0 ? (
        <EmptyState title="Kein Gespräch offen">
          Personen erscheinen hier, wenn sie eine Unterweisung mit Gespräch machen sollen.
        </EmptyState>
      ) : (
        <p className="text-lg">
          Erst sprechen, dann bestätigen. Das geht vor oder nach dem Quiz, auch mit mehreren zusammen.
        </p>
      )}
      {sorted.map(([topicId, topic]) => (
        <section key={topicId} className="flex flex-col gap-3" aria-labelledby={`thema-${topicId}`}>
          <h2 id={`thema-${topicId}`} className="text-2xl font-bold wrap-anywhere">
            {topic.title}
          </h2>
          <TalkForm
            topicId={topicId}
            title={topic.title}
            today={day}
            earliest={addMonths(day, -12)}
            people={[...topic.open]
              .sort((a, b) => Number(b.state === "talk") - Number(a.state === "talk"))
              .map((r) => ({
                id: r.userId,
                name: r.displayName,
                detail: r.state === "talk" ? "Bestanden, wartet auf das Gespräch" : "Lernt noch",
              }))}
          />
          {topic.confirmed.length > 0 && (
            <>
              <h3 className="text-lg font-semibold">Bestätigt, noch nicht unterschrieben</h3>
              <ul className={cardList} aria-label={`Bestätigt: ${topic.title}`}>
                {topic.confirmed.map((r) => (
                  <li key={r.userId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <span className="flex min-w-0 flex-col">
                      <span className="text-lg font-semibold wrap-anywhere">{r.displayName}</span>
                      <span className="text-base text-muted">
                        {formatDay(r.talk?.heldOn)} mit {r.talk?.instructorName}
                      </span>
                    </span>
                    {r.talk?.instructorUserId === ctx.userId && (
                      <WithdrawTalkButton talkId={r.talk.id} person={r.displayName} />
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ))}
    </Page>
  );
}
