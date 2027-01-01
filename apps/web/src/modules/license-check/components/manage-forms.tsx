"use client";
import { Plus } from "lucide-react";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  type ActionState,
  removeDriverAction,
  saveDriverAction,
  saveSettingsAction,
} from "@/app/fuehrerschein/actions";
import { ActionMenu, type ActionMenuItem } from "@/components/action-menu";
import { ConfirmDialog, DialogSheet } from "@/components/dialog-sheet";
import { checkboxClass, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";

interface DriverFormProps {
  people: { id: string; label: string }[];
  classes: readonly string[];
}

/** Vorbelegung beim Ändern der Klassen einer eingetragenen Person. */
interface DriverValues {
  userId: string;
  requiredClasses: readonly string[];
}

function DriverForm({ people, classes, initial }: DriverFormProps & { initial?: DriverValues }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveDriverAction, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Beim Ändern bleibt die gespeicherte Auswahl stehen, sonst ist das Formular für die nächste Person leer.
    if (state?.ok && !initial) form.current?.reset();
  }, [state, initial]);
  return (
    <form ref={form} action={action} onSubmit={keepInput(action, pending)} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Person</span>
        <select name="userId" required defaultValue={initial?.userId ?? ""} className={inputClass}>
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
                defaultChecked={initial ? initial.requiredClasses.includes(c) : c === "B"}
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

/** „Fahrer eintragen“: Formular im Dialog. Bleibt für weitere Personen offen. */
export function AddDriverButton({ people, classes }: DriverFormProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={button} size="compact" className="min-h-12 w-auto" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" className="size-5 shrink-0" />
        Fahrer eintragen
      </Button>
      <DialogSheet open={open} onOpenChange={setOpen} title="Fahrer eintragen" returnFocus={button}>
        <DriverForm people={people} classes={classes} />
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Schließen
        </Button>
      </DialogSheet>
    </>
  );
}

/**
 * Aktionen zu einer eingetragenen Person. Für gesperrte Personen (nicht mehr in `people`) bleibt nur
 * das Austragen.
 */
export function DriverMenu({
  userId,
  name,
  requiredClasses,
  people,
  classes,
}: DriverFormProps & DriverValues & { name: string }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const items: ActionMenuItem[] = [];
  if (people.some((p) => p.id === userId))
    items.push({ label: "Klassen ändern", onSelect: () => setEditing(true) });
  items.push({
    label: "Darf nicht mehr fahren",
    tone: "danger",
    disabled: pending,
    onSelect: () => setConfirming(true),
  });
  return (
    <div className="flex shrink-0 flex-col items-end gap-2">
      <ActionMenu iconOnly busy={pending} label="Aktionen" title={`Aktionen für ${name}`} items={items} />
      <DialogSheet open={editing} onOpenChange={setEditing} title={`Klassen von ${name}`}>
        <DriverForm people={people} classes={classes} initial={{ userId, requiredClasses }} />
        <Button variant="secondary" onClick={() => setEditing(false)}>
          Schließen
        </Button>
      </DialogSheet>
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
