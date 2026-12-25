import type { Metadata } from "next";
import { notFound } from "next/navigation";
import * as z from "zod";
import { FormattedText } from "@/components/formatted-text";
import { LiveRefresh } from "@/components/live-refresh";
import { Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { actionLink, card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { AskForm } from "@/modules/training/components/ask-form";
import { QuizForm } from "@/modules/training/components/quiz-form";
import { SignatureForm } from "@/modules/training/components/signature-form";
import { Steps } from "@/modules/training/components/steps";
import { formatDay, MODULE_ID, today } from "@/modules/training/domain";
import { myTraining } from "@/modules/training/service";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Unterweisung" };

/** Ein Thema: lernen, Quiz oder Lernpaket, Gespräch, Unterschrift. Oben steht immer der nächste Schritt. */
export default async function TrainingPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  const { id } = await params;
  const training = z.uuid().safeParse(id).success ? await myTraining(db(), ctx, id) : null;
  if (!training) notFound();
  const { row, version, videoUrl, talkRequired, inquiries } = training;
  const { state } = row;
  const learning = state === "learn";
  const quiz = version.kind === "quiz";

  const content = (
    <div className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}>
      <FormattedText text={version.body} />
      {videoUrl && (
        <a href={videoUrl} target="_blank" rel="noreferrer" className={actionLink}>
          Video ansehen (öffnet {new URL(videoUrl).hostname})
        </a>
      )}
    </div>
  );

  return (
    <Page
      title={row.title}
      subtitle={state === "done" ? undefined : `Erledigen bis ${formatDay(row.dueOn)}`}
      back={{ href: "/unterweisungen", label: "Unterweisungen" }}
    >
      <LiveRefresh topics={["training"]} />
      {row.overdue && <Notice tone="warning">Diese Unterweisung ist überfällig.</Notice>}
      {state !== "done" && <Steps state={state} talkRequired={talkRequired} quiz={quiz} />}

      {state === "done" && row.last && (
        <Notice tone="success">
          <p className="text-lg font-semibold">Erledigt am {formatDay(today(row.last.signedAt))}</p>
          <p>Gültig bis {formatDay(row.dueOn)}. Vorher bekommen Sie eine Erinnerung.</p>
          <a href={`/unterweisungen/nachweis/${row.last.id}`} download className={actionLink}>
            Nachweis herunterladen (PDF)
          </a>
        </Notice>
      )}
      {state === "talk" && (
        <Notice tone="info">
          <p className="text-lg font-semibold">Bestanden. Jetzt fehlt noch das Gespräch.</p>
          <p>
            Eine unterweisende Person bespricht das Thema kurz mit Ihnen und bestätigt es. Danach können Sie
            hier unterschreiben.
          </p>
        </Notice>
      )}
      {state === "sign" && (
        <section className="flex flex-col gap-3" aria-labelledby="unterschrift">
          <h2 id="unterschrift" className="text-2xl font-bold">
            Unterschrift
          </h2>
          {row.talk && (
            <p className="text-lg">
              Gespräch am {formatDay(row.talk.heldOn)} mit {row.talk.instructorName}
            </p>
          )}
          <div className={cn(card, "p-4 md:p-6")}>
            <SignatureForm topicId={row.topicId} />
          </div>
        </section>
      )}

      {learning ? (
        <>
          <section className="flex flex-col gap-3" aria-labelledby="inhalt">
            <h2 id="inhalt" className="text-2xl font-bold">
              {quiz ? "Lesen" : "Darum geht es"}
            </h2>
            {content}
          </section>
          <section className="flex flex-col gap-3" aria-labelledby="pruefen">
            <h2 id="pruefen" className="text-2xl font-bold">
              {quiz ? "Quiz" : "Lernpaket"}
            </h2>
            {quiz ? (
              <QuizForm
                key={version.id}
                topicId={row.topicId}
                versionId={version.id}
                questions={version.questions}
              />
            ) : (
              <>
                <p className="text-lg">
                  Das Lernpaket öffnet sich in MalerHub. Bitte bis zum Ende durchgehen, am besten mit WLAN.
                </p>
                <LinkButton href={`/unterweisungen/${row.topicId}/lernen`}>Lernpaket starten</LinkButton>
              </>
            )}
          </section>
        </>
      ) : (
        <details className="flex flex-col gap-3">
          <summary className="flex min-h-12 cursor-pointer items-center text-lg font-semibold text-accent">
            Inhalt noch einmal ansehen
          </summary>
          {content}
          {!quiz && (
            <LinkButton variant="secondary" href={`/unterweisungen/${row.topicId}/lernen`} className="mt-3">
              Lernpaket öffnen
            </LinkButton>
          )}
        </details>
      )}

      <section className="flex flex-col gap-3 border-t border-line pt-6" aria-labelledby="rueckfrage">
        <h2 id="rueckfrage" className="text-2xl font-bold">
          Etwas unklar?
        </h2>
        {inquiries.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label="Meine Rückfragen">
            {inquiries.map((q) => (
              <li key={q.id} className={cn(card, "flex flex-col gap-2 p-4")}>
                <p className="text-lg whitespace-pre-line wrap-anywhere">{q.body}</p>
                {q.answer ? (
                  <div className="border-l-3 border-accent pl-3">
                    <p className="font-semibold">Antwort</p>
                    <p className="text-lg whitespace-pre-line wrap-anywhere">{q.answer}</p>
                  </div>
                ) : (
                  <p className="text-base text-muted">
                    {q.resolvedAt ? "Persönlich geklärt." : "Wartet auf Antwort."}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        <AskForm topicId={row.topicId} />
      </section>
    </Page>
  );
}
