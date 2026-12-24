"use client";
import { type ReactNode, useActionState, useState } from "react";
import { assignAction, type CountState, confirmTalkAction } from "@/app/unterweisungen/actions";
import { checkboxClass, Field, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";

export interface PersonChoice {
  id: string;
  name: string;
  detail?: ReactNode;
}

/** Personen ankreuzen, mit „Alle auswählen“. */
function PeopleField({
  people,
  chosen,
  onChange,
}: {
  people: PersonChoice[];
  chosen: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}) {
  const all = people.length > 0 && people.every((p) => chosen.has(p.id));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    onChange(next);
  };
  const row = "flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-surface-2";
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 font-semibold">Personen</legend>
      <div className="flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line">
        {people.length > 1 && (
          <label className={cn(row, "bg-surface-2/60")}>
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => onChange(new Set(e.target.checked ? people.map((p) => p.id) : []))}
              className={checkboxClass}
            />
            <span className="text-lg font-semibold">Alle auswählen</span>
          </label>
        )}
        {people.map((p) => (
          <label key={p.id} className={row}>
            <input
              type="checkbox"
              name="userIds"
              value={p.id}
              checked={chosen.has(p.id)}
              onChange={(e) => toggle(p.id, e.target.checked)}
              className={checkboxClass}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-lg wrap-anywhere">{p.name}</span>
              {p.detail && <span className="text-base text-muted">{p.detail}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const plural = (n: number) => (n === 1 ? "1 Person" : `${n} Personen`);

/** Auswahl nach dem Speichern leeren, damit nichts versehentlich zweimal geht. */
function useChosen(state: CountState) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [seen, setSeen] = useState<CountState>(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.ok) setChosen(new Set());
  }
  return [chosen, setChosen] as const;
}

export function AssignForm({
  topicId,
  people,
  today,
  defaultDue,
  intervalMonths,
}: {
  topicId: string;
  people: PersonChoice[];
  today: string;
  defaultDue: string;
  intervalMonths: number;
}) {
  const [state, action, pending] = useActionState<CountState, FormData>(
    assignAction.bind(null, topicId),
    null,
  );
  const [chosen, setChosen] = useChosen(state);
  return (
    <form
      action={action}
      onSubmit={keepInput(action, pending)}
      className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}
    >
      <PeopleField people={people} chosen={chosen} onChange={setChosen} />
      <Field label="Erledigen bis" hint="Gilt auch für Personen, die schon einen Nachweis haben.">
        <input
          type="date"
          name="dueOn"
          required
          min={today}
          defaultValue={defaultDue}
          className={inputClass}
        />
      </Field>
      <Field
        label="Eigener Abstand in Monaten (freiwillig)"
        hint={`Leer: wie beim Thema (${intervalMonths}). Für Personen unter 18 höchstens 6.`}
      >
        <input
          type="number"
          name="intervalMonths"
          inputMode="numeric"
          min={1}
          max={24}
          className={inputClass}
        />
      </Field>
      <Button type="submit" busy={pending} disabled={chosen.size === 0}>
        {pending ? "Wird gespeichert …" : chosen.size > 0 ? `${plural(chosen.size)} zuweisen` : "Zuweisen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && (
        <Notice tone="success">
          {plural(state.data.count)} zugewiesen. Eine Benachrichtigung kommt in der App.
        </Notice>
      )}
    </form>
  );
}

export function TalkForm({
  topicId,
  title,
  people,
  today,
  earliest,
}: {
  topicId: string;
  title: string;
  people: PersonChoice[];
  today: string;
  earliest: string;
}) {
  const [state, action, pending] = useActionState<CountState, FormData>(
    confirmTalkAction.bind(null, topicId),
    null,
  );
  const [chosen, setChosen] = useChosen(state);
  // Alle bestätigt: nur noch die Rückmeldung, sonst bliebe eine leere Karte stehen.
  if (people.length === 0 && !state) return null;
  return (
    <form
      action={action}
      onSubmit={keepInput(action, pending)}
      aria-label={title}
      className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}
    >
      {people.length > 0 && (
        <>
          <PeopleField people={people} chosen={chosen} onChange={setChosen} />
          <Field label="Gespräch am">
            <input
              type="date"
              name="heldOn"
              required
              min={earliest}
              max={today}
              defaultValue={today}
              className={inputClass}
            />
          </Field>
          <p className="text-base">
            Ich habe das Thema mit den ausgewählten Personen besprochen, auf den Arbeitsplatz bezogen und ihre
            Fragen geklärt.
          </p>
          <Button type="submit" busy={pending} disabled={chosen.size === 0}>
            {pending
              ? "Wird gespeichert …"
              : chosen.size > 0
                ? `Gespräch mit ${plural(chosen.size)} bestätigen`
                : "Gespräch bestätigen"}
          </Button>
        </>
      )}
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && (
        <Notice tone="success">
          Bestätigt für {plural(state.data.count)}. Jetzt kann unterschrieben werden.
        </Notice>
      )}
    </form>
  );
}
