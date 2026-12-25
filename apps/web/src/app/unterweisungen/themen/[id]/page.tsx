import { can } from "@malerhub/auth";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import * as z from "zod";
import { FormattedText } from "@/components/formatted-text";
import { LiveRefresh } from "@/components/live-refresh";
import { NoAccess, Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { DraftEditor } from "@/modules/training/components/draft-editor";
import { StartDraftButton, TopicMenu } from "@/modules/training/components/topic-actions";
import { TopicForm } from "@/modules/training/components/topic-form";
import { getTopic } from "@/modules/training/content";
import { formatDay, MODULE_ID, today } from "@/modules/training/domain";
import { freePackages } from "@/modules/training/free-packages";
import { templateForTitle } from "@/modules/training/templates";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Thema" };

/** Thema bearbeiten: Inhalt (Entwurf oder veröffentlicht), Personen, Regeln. */
export default async function TopicPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.manage")) return <NoAccess title="Thema" />;
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  const view = z.uuid().safeParse(id).success ? await getTopic(db(), ctx, id) : null;
  if (!view) notFound();
  const { topic, draft, published, people } = view;
  const archived = topic.archivedAt !== null;

  return (
    <Page
      title={topic.title}
      back={{ href: "/unterweisungen/themen", label: "Themen" }}
      action={<TopicMenu topicId={id} title={topic.title} archived={archived} />}
    >
      <LiveRefresh topics={["training"]} />
      {archived && (
        <Notice tone="warning">
          Archiviert. Niemand muss dieses Thema lernen, Nachweise bleiben erhalten.
        </Notice>
      )}
      {published && !archived && (
        <div className={cn(card, "flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between")}>
          <p className="text-lg">
            {people === 0
              ? "Noch niemandem zugewiesen."
              : `${people === 1 ? "1 Person" : `${people} Personen`} zugewiesen.`}
          </p>
          <div className="flex flex-col gap-2 md:flex-row">
            <LinkButton
              variant={people === 0 ? "primary" : "secondary"}
              href={`/unterweisungen/themen/${id}/personen`}
              className="md:w-auto"
            >
              Personen zuweisen
            </LinkButton>
            {people > 0 && (
              <LinkButton
                variant="secondary"
                href={`/unterweisungen/liste/${id}`}
                download
                className="md:w-auto"
              >
                Unterschriftenliste (PDF)
              </LinkButton>
            )}
          </div>
        </div>
      )}

      <section className="flex flex-col gap-4" aria-labelledby="inhalt">
        <h2 id="inhalt" className="text-2xl font-bold">
          {draft ? (published ? "Neuer Inhalt (Entwurf)" : "Inhalt (Entwurf)") : "Inhalt"}
        </h2>
        {draft ? (
          <>
            {published?.publishedAt && (
              <Notice>
                Bis zur Veröffentlichung gilt weiter der Inhalt vom {formatDay(today(published.publishedAt))}.
              </Notice>
            )}
            <DraftEditor
              key={draft.id}
              topicId={id}
              firstVersion={!published}
              freePackages={freePackages(templateForTitle(topic.title)?.packages ?? [])}
              draft={{
                revision: draft.revision,
                kind: draft.kind,
                body: draft.body,
                questions: draft.questions,
                package: draft.package && { title: draft.package.title },
              }}
            />
          </>
        ) : (
          published && (
            <>
              <p className="text-base text-muted">
                Veröffentlicht am {formatDay(today(published.publishedAt ?? undefined))} ·{" "}
                {published.kind === "quiz"
                  ? `${published.questions.length} ${published.questions.length === 1 ? "Quizfrage" : "Quizfragen"}`
                  : `Lernpaket „${published.package?.title ?? ""}“`}
              </p>
              <div className={cn(card, "p-4 md:p-6")}>
                <FormattedText text={published.body} />
              </div>
              {published.package && (
                <LinkButton variant="secondary" href={`/unterweisungen/themen/${id}/vorschau`}>
                  Lernpaket ansehen
                </LinkButton>
              )}
              <StartDraftButton topicId={id} />
            </>
          )
        )}
      </section>

      <section className="flex flex-col gap-4 border-t border-line pt-6" aria-labelledby="regeln">
        <h2 id="regeln" className="text-2xl font-bold">
          Name und Regeln
        </h2>
        <TopicForm topic={topic} />
      </section>
    </Page>
  );
}
