"use client";
import { useActionState, useState } from "react";
import { type ActionState, approveAction, rejectAction } from "@/app/fuehrerschein/actions";
import { Button, Notice } from "@/components/ui";

const field = "min-h-14 w-full rounded-xl border-2 border-neutral-300 px-4 text-lg";

/** Bestätigen: Klassen, Ablaufdatum, Prüfdatum; Prüfer ist die angemeldete Person. */
export function ApproveForm({
  checkId,
  classes,
  preselected,
  today,
  reviewerName,
}: {
  checkId: string;
  classes: readonly string[];
  preselected: string[];
  today: string;
  reviewerName: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(approveAction, null);
  const [unlimited, setUnlimited] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-4 rounded-xl border-2 border-green-300 p-4">
      <h2 className="text-2xl font-bold">Bestätigen</h2>
      <input type="hidden" name="checkId" value={checkId} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Klassen laut Führerschein</legend>
        <div className="grid grid-cols-4 gap-2">
          {classes.map((c) => (
            <label
              key={c}
              className="flex min-h-12 items-center gap-2 rounded-lg border-2 border-neutral-200 px-2"
            >
              <input
                type="checkbox"
                name="licenseClasses"
                value={c}
                defaultChecked={preselected.includes(c)}
                className="size-6"
              />
              <span className="text-lg">{c}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Gültig bis</span>
        <input
          name="licenseExpiresOn"
          type="date"
          disabled={unlimited}
          required={!unlimited}
          className={field}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3">
        <input
          type="checkbox"
          name="unlimited"
          checked={unlimited}
          onChange={(e) => setUnlimited(e.target.checked)}
          className="size-6"
        />
        <span className="text-lg">unbefristet (alter Führerschein)</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Prüfdatum</span>
        <input name="checkedOn" type="date" defaultValue={today} max={today} required className={field} />
      </label>
      <p className="text-base text-neutral-700">
        Prüfer: {reviewerName}. Nach dem Bestätigen werden die Fotos gelöscht.
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? "Wird gespeichert …" : "Bestätigen und Fotos löschen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

/** Ablehnen mit Grund (z. B. unscharf). Die Person wird gebeten, neu zu fotografieren. */
export function RejectForm({ checkId }: { checkId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(rejectAction, null);
  return (
    <form action={action} className="flex flex-col gap-4 rounded-xl border-2 border-red-200 p-4">
      <h2 className="text-2xl font-bold">Ablehnen</h2>
      <input type="hidden" name="checkId" value={checkId} />
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Grund (sieht die Person)</span>
        <textarea name="reason" required minLength={3} maxLength={300} rows={2} className={`${field} py-3`} />
      </label>
      <Button type="submit" variant="danger" disabled={pending}>
        {pending ? "Wird gespeichert …" : "Ablehnen und Fotos löschen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
