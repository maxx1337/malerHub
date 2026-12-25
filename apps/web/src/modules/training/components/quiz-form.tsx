"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { submitQuizAction } from "@/app/unterweisungen/actions";
import { checkboxClass } from "@/components/form";
import { Button, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import type { PublicQuestion, QuizMistake } from "../domain";
import { useAction } from "./use-action";

/** Quiz: geprüft wird auf dem Server. Falsche Antworten bleiben stehen und bekommen ihre Erklärung. */
export function QuizForm({
  topicId,
  versionId,
  questions,
}: {
  topicId: string;
  versionId: string;
  questions: PublicQuestion[];
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<number[][]>(() => questions.map(() => []));
  const [mistakes, setMistakes] = useState<QuizMistake[]>([]);
  const [passed, setPassed] = useState(false);
  const { run, pending, error, setError } = useAction();
  const form = useRef<HTMLFormElement>(null);

  function choose(question: number, option: number, multiple: boolean, checked: boolean) {
    setAnswers((all) =>
      all.map((given, i) => {
        if (i !== question) return given;
        if (!multiple) return [option];
        return checked ? [...given, option] : given.filter((o) => o !== option);
      }),
    );
    // Eine geänderte Antwort ist nicht mehr als falsch markiert.
    setMistakes((all) => all.filter((m) => m.index !== question));
  }

  const focusQuestion = (index: number) =>
    form.current?.querySelector<HTMLElement>(`[data-question="${index}"]`)?.focus();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending || passed) return;
    const open = answers.findIndex((a) => a.length === 0);
    if (open >= 0) {
      setError(`Bitte Frage ${open + 1} noch beantworten.`);
      focusQuestion(open);
      return;
    }
    run(
      () => submitQuizAction({ topicId, versionId, answers }),
      (result) => {
        if (!result.ok) return;
        setMistakes(result.data.mistakes);
        const first = result.data.mistakes[0];
        if (first) focusQuestion(first.index);
        else {
          setPassed(true);
          router.refresh();
        }
      },
    );
  }

  return (
    <form ref={form} onSubmit={submit} className="flex flex-col gap-4">
      {questions.map((q, index) => {
        const mistake = mistakes.find((m) => m.index === index);
        const hintId = `frage-${index}-hinweis`;
        return (
          <fieldset
            // biome-ignore lint/suspicious/noArrayIndexKey: feste Reihenfolge, die Nummer ist die Kennung
            key={index}
            data-question={index}
            tabIndex={-1}
            aria-describedby={mistake ? hintId : undefined}
            className={cn(card, "flex flex-col gap-2 p-4 outline-none", mistake && "border-danger")}
          >
            <legend className="contents">
              <span className="text-lg font-semibold">
                {index + 1}. {q.text}
              </span>
            </legend>
            {q.multiple && <p className="text-base text-muted">Mehrere Antworten sind richtig.</p>}
            {q.options.map((option, o) => (
              <label
                // biome-ignore lint/suspicious/noArrayIndexKey: feste Reihenfolge, die Nummer ist die Kennung
                key={o}
                className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 py-2 text-lg has-checked:border-accent has-checked:bg-accent-subtle"
              >
                <input
                  type={q.multiple ? "checkbox" : "radio"}
                  name={`frage-${index}`}
                  checked={answers[index]?.includes(o) ?? false}
                  onChange={(e) => choose(index, o, q.multiple, e.target.checked)}
                  className={checkboxClass}
                />
                <span className="min-w-0 wrap-anywhere">{option}</span>
              </label>
            ))}
            {mistake && (
              <div id={hintId}>
                <Notice tone="error">
                  <span className="font-semibold">Noch nicht richtig.</span> {mistake.hint}
                </Notice>
              </div>
            )}
          </fieldset>
        );
      })}
      <Button type="submit" busy={pending || passed}>
        {pending || passed ? "Wird geprüft …" : "Antworten prüfen"}
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
      {mistakes.length > 0 && (
        <Notice tone="warning">
          {mistakes.length === 1 ? "Eine Antwort stimmt" : `${mistakes.length} Antworten stimmen`} noch nicht.
          Ändern und noch einmal prüfen, so oft Sie möchten.
        </Notice>
      )}
      <p className="text-base text-muted">Gespeichert wird nur, dass Sie bestanden haben. Keine Fehler.</p>
    </form>
  );
}
