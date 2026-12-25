"use client";
import { useActionState, useEffect, useRef } from "react";
import { type ActionState, askQuestionAction } from "@/app/unterweisungen/actions";
import { Field, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { MAX_INQUIRY } from "../domain";

export function AskForm({ topicId }: { topicId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    askQuestionAction.bind(null, topicId),
    null,
  );
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} onSubmit={keepInput(action, pending)} className="flex flex-col gap-3">
      <Field label="Ihre Frage" hint="Sehen nur die Personen, die unterweisen.">
        <textarea name="body" required rows={3} maxLength={MAX_INQUIRY} className={cn(inputClass, "py-3")} />
      </Field>
      <Button type="submit" variant="secondary" busy={pending}>
        {pending ? "Wird gesendet …" : "Frage senden"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && <Notice tone="success">Gesendet. Die Antwort steht dann hier.</Notice>}
    </form>
  );
}
