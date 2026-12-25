"use client";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { discardDraftAction, saveDraftAction } from "@/app/unterweisungen/actions";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { checkboxClass, Field, inputClass } from "@/components/form";
import { FormattedTextarea } from "@/components/formatted-textarea";
import { Button, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { MAX_BODY, MAX_OPTIONS, MAX_QUESTIONS, type QuizQuestion } from "../domain";
import type { FreePackage } from "../free-packages";
import { PackageUpload } from "./package-upload";
import { useAction } from "./use-action";

type Kind = "quiz" | "scorm";
interface EditOption {
  key: number;
  text: string;
  correct: boolean;
}
interface EditQuestion {
  key: number;
  text: string;
  options: EditOption[];
  hint: string;
}

/** Entwurf eines Inhalts: Text mit Quizfragen oder Lernpaket. Gespeichert wird immer der ganze Entwurf. */
export function DraftEditor({
  topicId,
  draft,
  firstVersion,
  freePackages,
}: {
  topicId: string;
  draft: {
    revision: number;
    kind: Kind;
    body: string;
    questions: QuizQuestion[];
    package: { title: string } | null;
  };
  /** Noch nie veröffentlicht: Verwerfen gibt es dann nicht. */
  firstVersion: boolean;
  /** Kostenlose Lernpakete, die zum Thema passen. */
  freePackages: FreePackage[];
}) {
  const router = useRouter();
  const nextKey = useRef(1000);
  const newKey = () => nextKey.current++;
  const [kind, setKind] = useState<Kind>(draft.kind);
  const [questions, setQuestions] = useState<EditQuestion[]>(() =>
    draft.questions.map((q, i) => ({
      key: i,
      text: q.text,
      hint: q.hint,
      options: q.options.map((text, o) => ({ key: o, text, correct: q.correct.includes(o) })),
    })),
  );
  const [revision, setRevision] = useState(draft.revision);
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState<"publish" | "discard" | null>(null);
  const { run, pending, error } = useAction();
  const form = useRef<HTMLFormElement>(null);

  const emptyOption = (): EditOption => ({ key: newKey(), text: "", correct: false });
  const change = (key: number, update: (q: EditQuestion) => EditQuestion) =>
    setQuestions((all) => all.map((q) => (q.key === key ? update(q) : q)));

  function save(publish: boolean) {
    if (!form.current || pending) return;
    setSaved(false);
    const input = {
      kind,
      body: String(new FormData(form.current).get("body") ?? ""),
      questions: questions.map((q) => ({
        text: q.text,
        options: q.options.map((o) => o.text),
        correct: q.options.flatMap((o, i) => (o.correct ? [i] : [])),
        hint: q.hint,
      })),
    };
    run(
      async () => {
        const result = await saveDraftAction(topicId, revision, input, publish);
        const next = result.ok ? result.data.revision : result.revision;
        if (next !== undefined) setRevision(next);
        return result;
      },
      () => {
        setSaved(true);
        router.refresh();
      },
    );
  }

  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
      noValidate
      className="flex flex-col gap-6"
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Wie wird gelernt?</legend>
        <div className="grid gap-2 md:grid-cols-2">
          {(
            [
              ["quiz", "Text und Quiz", "Lesen und danach Fragen beantworten."],
              ["scorm", "Lernpaket", "Fertiger Kurs mit Bildern oder Video (SCORM 1.2)."],
            ] as const
          ).map(([value, label, hint]) => (
            <label
              key={value}
              className="flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border border-line-strong bg-surface p-4 has-checked:border-accent has-checked:bg-accent-subtle"
            >
              <input
                type="radio"
                name="kind"
                value={value}
                checked={kind === value}
                onChange={() => setKind(value)}
                className={cn(checkboxClass, "mt-0.5")}
              />
              <span className="flex flex-col">
                <span className="text-lg font-semibold">{label}</span>
                <span className="text-base text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {kind === "scorm" && (
        <PackageUpload
          topicId={topicId}
          current={draft.package}
          freePackages={freePackages}
          // Mehr als ein Schritt: Jemand anderes hat auch geändert. Der alte Stand bleibt, Speichern warnt dann.
          onAttached={(next) => setRevision((mine) => (next === mine + 1 ? next : mine))}
        />
      )}

      <FormattedTextarea
        label={kind === "quiz" ? "Lerntext" : "Inhalt in Stichworten"}
        name="body"
        defaultValue={draft.body}
        maxLength={MAX_BODY}
        rows={kind === "quiz" ? 12 : 6}
        hint="Steht auch im Nachweis und auf der Unterschriftenliste."
      />

      {kind === "quiz" && (
        <section className="flex flex-col gap-4" aria-labelledby="quizfragen">
          <h3 id="quizfragen" className="text-xl font-bold">
            Quizfragen
          </h3>
          {questions.length === 0 && (
            <p className="text-lg text-muted">Noch keine Frage. Mindestens eine ist nötig, fünf sind gut.</p>
          )}
          {questions.map((q, index) => (
            <fieldset key={q.key} className={cn(card, "flex min-w-0 flex-col gap-3 p-4")}>
              <legend className="contents">
                <span className="text-lg font-semibold">Frage {index + 1}</span>
              </legend>
              <Field label="Frage">
                <input
                  value={q.text}
                  maxLength={300}
                  onChange={(e) => change(q.key, (x) => ({ ...x, text: e.target.value }))}
                  className={inputClass}
                />
              </Field>
              <p className="font-semibold">Antworten (richtige ankreuzen)</p>
              <ul className="flex flex-col gap-2">
                {q.options.map((o, n) => (
                  <li key={o.key} className="flex items-center gap-2">
                    <label className="flex size-12 shrink-0 items-center justify-center">
                      <span className="sr-only">Antwort {n + 1} ist richtig</span>
                      <input
                        type="checkbox"
                        checked={o.correct}
                        onChange={(e) =>
                          change(q.key, (x) => ({
                            ...x,
                            options: x.options.map((y) =>
                              y.key === o.key ? { ...y, correct: e.target.checked } : y,
                            ),
                          }))
                        }
                        className={checkboxClass}
                      />
                    </label>
                    <input
                      aria-label={`Frage ${index + 1}, Antwort ${n + 1}`}
                      value={o.text}
                      maxLength={200}
                      onChange={(e) =>
                        change(q.key, (x) => ({
                          ...x,
                          options: x.options.map((y) =>
                            y.key === o.key ? { ...y, text: e.target.value } : y,
                          ),
                        }))
                      }
                      className={cn(inputClass, "min-w-0 flex-1")}
                    />
                    {q.options.length > 2 && (
                      <Button
                        variant="secondary"
                        size="compact"
                        className="size-12 shrink-0 px-0"
                        aria-label={`Antwort ${n + 1} von Frage ${index + 1} entfernen`}
                        onClick={() =>
                          change(q.key, (x) => ({
                            ...x,
                            options: x.options.filter((y) => y.key !== o.key),
                          }))
                        }
                      >
                        <Trash2 aria-hidden="true" className="size-5" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {q.options.length < MAX_OPTIONS && (
                <Button
                  variant="outline"
                  size="compact"
                  onClick={() => change(q.key, (x) => ({ ...x, options: [...x.options, emptyOption()] }))}
                >
                  <Plus aria-hidden="true" className="size-5" />
                  Antwort hinzufügen
                </Button>
              )}
              <Field label="Erklärung (freiwillig)" hint="Erscheint, wenn die Antwort falsch war.">
                <input
                  value={q.hint}
                  maxLength={500}
                  onChange={(e) => change(q.key, (x) => ({ ...x, hint: e.target.value }))}
                  className={inputClass}
                />
              </Field>
              <Button
                variant="danger"
                size="compact"
                onClick={() => setQuestions((all) => all.filter((x) => x.key !== q.key))}
              >
                Frage {index + 1} entfernen
              </Button>
            </fieldset>
          ))}
          {questions.length < MAX_QUESTIONS && (
            <Button
              variant="secondary"
              onClick={() =>
                setQuestions((all) => [
                  ...all,
                  { key: newKey(), text: "", hint: "", options: [emptyOption(), emptyOption()] },
                ])
              }
            >
              <Plus aria-hidden="true" className="size-5" />
              Frage hinzufügen
            </Button>
          )}
        </section>
      )}

      <div className="flex flex-col gap-3">
        {error && <Notice tone="error">{error}</Notice>}
        {saved && !pending && <Notice tone="success">Entwurf gespeichert.</Notice>}
        <Button busy={pending} onClick={() => setConfirm("publish")}>
          {pending ? "Wird gespeichert …" : "Veröffentlichen"}
        </Button>
        <Button type="submit" variant="secondary" busy={pending}>
          Entwurf speichern
        </Button>
        {!firstVersion && (
          <Button variant="danger" busy={pending} onClick={() => setConfirm("discard")}>
            Entwurf verwerfen
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm === "publish"}
        onOpenChange={() => setConfirm(null)}
        title="Inhalt veröffentlichen?"
        description="Alle zugewiesenen Personen lernen ab jetzt diesen Inhalt. Er lässt sich danach nicht mehr ändern, nur durch einen neuen ersetzen. Vorhandene Nachweise bleiben gültig."
        confirmLabel="Veröffentlichen"
        onConfirm={() => save(true)}
      />
      <ConfirmDialog
        open={confirm === "discard"}
        onOpenChange={() => setConfirm(null)}
        title="Entwurf verwerfen?"
        description="Der Entwurf wird gelöscht. Der veröffentlichte Inhalt bleibt."
        confirmLabel="Verwerfen"
        danger
        onConfirm={() =>
          run(
            () => discardDraftAction(topicId),
            () => router.refresh(),
          )
        }
      />
    </form>
  );
}
