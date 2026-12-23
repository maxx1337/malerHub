"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  type ActionState,
  removeDriverAction,
  saveDriverAction,
  saveSettingsAction,
} from "@/app/fuehrerschein/actions";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";

const field = "min-h-14 w-full rounded-xl border border-line-strong bg-surface px-4 text-lg";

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
        <select name="userId" required defaultValue="" className={field}>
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
                className="size-6"
              />
              <span className="text-lg">{c}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Button type="submit" disabled={pending}>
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
  if (!confirming) {
    return (
      <Button variant="secondary" onClick={() => setConfirming(true)}>
        Darf nicht mehr fahren
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-base">
        {name} austragen? Offene Kontrolle und Fotos werden gelöscht, frühere Prüfnachweise bleiben.
      </p>
      <Button
        variant="danger"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await removeDriverAction(userId);
            if (result && !result.ok) setMessage(result.message);
          })
        }
      >
        Ja, austragen
      </Button>
      <Button variant="secondary" onClick={() => setConfirming(false)}>
        Abbrechen
      </Button>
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
        <select name="responsibleUserId" defaultValue={responsibleUserId ?? ""} className={field}>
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
          className={field}
        />
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Wird gespeichert …" : "Einstellungen speichern"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && <Notice tone="success">Gespeichert.</Notice>}
    </form>
  );
}
