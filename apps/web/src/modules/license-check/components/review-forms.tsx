"use client";
import { useActionState, useId, useState } from "react";
import { type ActionState, approveAction, rejectAction } from "@/app/fuehrerschein/actions";
import { DialogSheet } from "@/components/dialog-sheet";
import { checkboxClass, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";

/**
 * Bestätigen: Klassen, Ablaufdatum, Prüfdatum; Prüfer ist die angemeldete Person. „Prüfung
 * bestätigen“ wird erst aktiv, wenn alle nötigen Klassen abgehakt sind (Issue #88).
 */
export function ApproveForm({
  checkId,
  classes,
  required,
  preselected,
  today,
  reviewerName,
}: {
  checkId: string;
  classes: readonly string[];
  required: string[];
  preselected: string[];
  today: string;
  reviewerName: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(approveAction, null);
  const [unlimited, setUnlimited] = useState(false);
  const [checked, setChecked] = useState(() => new Set(preselected));
  const missing = required.filter((c) => !checked.has(c));
  const hintId = useId();
  const toggle = (c: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(c);
      else next.delete(c);
      return next;
    });

  return (
    <form
      action={action}
      onSubmit={keepInput(action, pending)}
      className="flex flex-col gap-4 rounded-xl border border-success/60 bg-surface p-4 md:p-6"
    >
      <h2 className="text-2xl font-bold">Prüfung bestätigen</h2>
      <input type="hidden" name="checkId" value={checkId} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">
          Klassen laut Führerschein (nötig: {required.join(", ")})
        </legend>
        <div className="grid grid-cols-4 gap-2">
          {classes.map((c) => (
            <label key={c} className="flex min-h-12 items-center gap-2 rounded-lg border border-line px-2">
              <input
                type="checkbox"
                name="licenseClasses"
                value={c}
                checked={checked.has(c)}
                onChange={(e) => toggle(c, e.target.checked)}
                className={checkboxClass}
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
          className={inputClass}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3">
        <input
          type="checkbox"
          name="unlimited"
          checked={unlimited}
          onChange={(e) => setUnlimited(e.target.checked)}
          className={checkboxClass}
        />
        <span className="text-lg">unbefristet (alter Führerschein)</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Prüfdatum</span>
        <input
          name="checkedOn"
          type="date"
          defaultValue={today}
          max={today}
          required
          className={inputClass}
        />
      </label>
      <p className="text-base text-muted">
        Prüfer: {reviewerName}. Nach dem Bestätigen werden die Fotos gelöscht.
      </p>
      {missing.length > 0 && (
        <p id={hintId} className="text-base font-semibold">
          Zum Bestätigen bitte abhaken: {missing.join(", ")}. Fehlt die Klasse im Führerschein, ändern Sie die
          nötigen Klassen unter „Fahrer eintragen und Einstellungen“.
        </p>
      )}
      <Button
        type="submit"
        busy={pending}
        disabled={missing.length > 0}
        aria-describedby={missing.length > 0 ? hintId : undefined}
      >
        {pending ? "Wird gespeichert …" : "Prüfung bestätigen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

/**
 * Neue Fotos anfordern: im Dialog (Handy: Sheet) wählen, welche Seite neu fotografiert werden soll,
 * und den Grund als Nachricht an die Person schreiben. Die nicht gewählte Seite bleibt.
 */
export function RequestPhotos({ checkId, personName }: { checkId: string; personName: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(rejectAction, null);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Neue Fotos anfordern
      </Button>
      <DialogSheet
        open={open}
        onOpenChange={setOpen}
        title="Neue Fotos anfordern"
        description={`${personName} bekommt die Nachricht und fotografiert die gewählten Seiten neu.`}
      >
        <form action={action} onSubmit={keepInput(action, pending)} className="flex flex-col gap-4">
          <input type="hidden" name="checkId" value={checkId} />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-semibold">Welche Seite neu fotografieren?</legend>
            {(
              [
                ["front", "Vorderseite"],
                ["back", "Rückseite"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex min-h-12 items-center gap-3 rounded-lg border border-line px-3"
              >
                <input type="checkbox" name="sides" value={value} className={checkboxClass} />
                <span className="text-lg">{label}</span>
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Nachricht an {personName}</span>
            <textarea
              name="reason"
              required
              minLength={3}
              maxLength={300}
              rows={3}
              placeholder="z. B. Foto unscharf, Klassen und Daten müssen lesbar sein."
              className={`${inputClass} py-3`}
            />
          </label>
          {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
          <Button type="submit" busy={pending}>
            {pending ? "Wird gesendet …" : "Anfrage senden"}
          </Button>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Abbrechen
          </Button>
        </form>
      </DialogSheet>
    </>
  );
}
