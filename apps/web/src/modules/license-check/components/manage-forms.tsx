"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  type ActionState,
  removeDriverAction,
  saveDriverAction,
  saveSettingsAction,
} from "@/app/fuehrerschein/actions";
import { ConfirmDialog } from "@/components/dialog-sheet";
import { checkboxClass, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";

export function DriverForm({
  people,
  classes,
}: {
  people: { id: string; label: string }[];
  classes: readonly string[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveDriverAction, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} onSubmit={keepInput(action, pending)} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Person</span>
        <select name="userId" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Bitte wählen
          </option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Nötige Klassen</legend>
        <div className="grid grid-cols-4 gap-2">
          {classes.map((c) => (
            <label key={c} className="flex min-h-12 items-center gap-2 rounded-lg border border-line px-2">
              <input
                type="checkbox"
                name="requiredClasses"
                value={c}
                defaultChecked={c === "B"}
                className={checkboxClass}
              />
              <span className="text-lg">{c}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Button type="submit" busy={pending}>
        {pending ? "Wird gespeichert …" : "Speichern"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && <Notice tone="success">Gespeichert. Die Person bekommt die Aufgabe in der App.</Notice>}
    </form>
  );
}

export function RemoveDriverButton({ userId, name }: { userId: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        size="compact"
        busy={pending}
        className="sm:w-auto"
        onClick={() => setConfirming(true)}
      >
        Darf nicht mehr fahren<span className="sr-only">: {name}</span>
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${name} austragen?`}
        description="Offene Kontrolle und Fotos werden gelöscht, frühere Prüfnachweise bleiben."
        confirmLabel="Ja, austragen"
        danger
        onConfirm={() =>
          startTransition(async () => {
            const result = await removeDriverAction(userId);
            setMessage(result && !result.ok ? result.message : null);
          })
        }
      />
      {message && <Notice tone="error">{message}</Notice>}
    </div>
  );
}

export function SettingsForm({
  office,
  responsibleUserId,
  intervalMonths,
}: {
  office: { id: string; displayName: string }[];
  responsibleUserId: string | null;
  intervalMonths: number;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveSettingsAction, null);
  return (
    <form action={action} onSubmit={keepInput(action, pending)} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Zuständig im Büro (bekommt Hinweise per E-Mail)</span>
        <select name="responsibleUserId" defaultValue={responsibleUserId ?? ""} className={inputClass}>
          <option value="">Niemand</option>
          {office.map((p) => (
            <option key={p.id} value={p.id}>
              {p.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Prüfung alle … Monate</span>
        <input
          name="intervalMonths"
          type="number"
          inputMode="numeric"
          min={1}
          max={24}
          defaultValue={intervalMonths}
          required
          className={inputClass}
        />
      </label>
      <Button type="submit" busy={pending}>
        {pending ? "Wird gespeichert …" : "Einstellungen speichern"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && <Notice tone="success">Gespeichert.</Notice>}
    </form>
  );
}
