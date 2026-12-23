"use client";
import { useActionState, useState } from "react";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import { type QuietHoursState, saveQuietHoursAction } from "./actions";

const field =
  "min-h-14 w-full rounded-xl border border-line-strong bg-surface px-4 text-lg disabled:opacity-60";

/** Ruhezeit: keine Benachrichtigungen in dieser Zeit, danach ein Sammel-Hinweis. */
export function QuietHoursForm({
  initial,
}: {
  initial: { enabled: boolean; start: string; end: string; weekends: boolean };
}) {
  const [state, action, pending] = useActionState<QuietHoursState, FormData>(saveQuietHoursAction, null);
  const [enabled, setEnabled] = useState(initial.enabled);
  return (
    <form action={action} onSubmit={keepInput(action, pending)} className="flex flex-col gap-3">
      <label className="flex min-h-14 items-center gap-3 text-lg font-semibold">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={initial.enabled}
          onChange={(e) => setEnabled(e.currentTarget.checked)}
          className="size-6 accent-accent"
        />
        Ruhezeit einhalten
      </label>
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Von</span>
          <input
            name="start"
            type="time"
            required
            defaultValue={initial.start}
            disabled={!enabled}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Bis</span>
          <input
            name="end"
            type="time"
            required
            defaultValue={initial.end}
            disabled={!enabled}
            className={field}
          />
        </label>
      </div>
      <label className="flex min-h-14 items-center gap-3 text-lg">
        <input
          type="checkbox"
          name="weekends"
          defaultChecked={initial.weekends}
          disabled={!enabled}
          className="size-6 accent-accent"
        />
        Auch am Wochenende ganztags
      </label>
      {/* Deaktivierte Felder werden nicht gesendet: Werte trotzdem mitschicken. */}
      {!enabled && (
        <>
          <input type="hidden" name="start" value={initial.start} />
          <input type="hidden" name="end" value={initial.end} />
          {initial.weekends && <input type="hidden" name="weekends" value="on" />}
        </>
      )}
      <Button type="submit" variant="secondary" disabled={pending} className="sm:self-start">
        {pending ? "Wird gespeichert …" : "Ruhezeit speichern"}
      </Button>
      {state?.ok === true && <Notice tone="success">Gespeichert.</Notice>}
      {state?.ok === false && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
