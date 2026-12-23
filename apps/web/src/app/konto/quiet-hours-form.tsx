"use client";
import { useActionState, useState } from "react";
import { checkboxClass, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import { type QuietHoursState, saveQuietHoursAction } from "./actions";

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
          className={checkboxClass}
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
            className={inputClass}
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
            className={inputClass}
          />
        </label>
      </div>
      <label className="flex min-h-14 items-center gap-3 text-lg">
        <input
          type="checkbox"
          name="weekends"
          defaultChecked={initial.weekends}
          disabled={!enabled}
          className={checkboxClass}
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
      <Button type="submit" variant="secondary" busy={pending} className="sm:self-start">
        {pending ? "Wird gespeichert …" : "Ruhezeit speichern"}
      </Button>
      {state?.ok === true && <Notice tone="success">Gespeichert.</Notice>}
      {state?.ok === false && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
