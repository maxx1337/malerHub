"use client";
import { type FormEvent, startTransition, useActionState } from "react";
import { FormattedTextarea } from "@/components/formatted-textarea";
import { Button, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { MAX_BODY_LENGTH, MAX_TITLE_LENGTH } from "../domain";

type FormState = { ok: false; message: string } | null;
const field = "min-h-14 w-full rounded-xl border border-line-strong bg-surface px-4 text-lg";

/** Aushang schreiben oder ändern. Einfache Felder, Ablaufdatum freiwillig. */
export function AnnouncementForm({
  action,
  initial,
  submitLabel,
  today,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  initial?: { title: string; body: string; pinned: boolean; expiresOn: string | null };
  submitLabel: string;
  today: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, null);
  /** Selbst absenden statt `action`: React leert das Formular sonst auch nach einem Fehler. */
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const form = new FormData(e.currentTarget);
    startTransition(() => formAction(form));
  }
  return (
    <form action={formAction} onSubmit={submit} className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Überschrift</span>
        <input
          name="title"
          required
          maxLength={MAX_TITLE_LENGTH}
          defaultValue={initial?.title}
          autoComplete="off"
          className={field}
        />
      </label>
      <FormattedTextarea
        label="Text"
        name="body"
        defaultValue={initial?.body}
        maxLength={MAX_BODY_LENGTH}
        hint="Bitte keine Gesundheits- oder Privatangaben über Personen."
      />
      <label className="flex min-h-14 items-center gap-3 text-lg">
        <input
          type="checkbox"
          name="pinned"
          defaultChecked={initial?.pinned}
          className="size-6 accent-accent"
        />
        Oben anheften
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Gilt bis (freiwillig)</span>
        <input
          type="date"
          name="expiresOn"
          min={today}
          defaultValue={initial?.expiresOn ?? ""}
          className={field}
        />
        <span className="text-base text-muted">Danach verschwindet der Aushang und wird gelöscht.</span>
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Wird gespeichert …" : submitLabel}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
