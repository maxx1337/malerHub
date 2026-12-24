"use client";
import { useActionState, useState } from "react";
import { type ActionState, createTopicAction, updateTopicAction } from "@/app/unterweisungen/actions";
import { checkboxClass, Field, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { MAX_INTERVAL, MAX_TITLE } from "../domain";

export interface TopicRules {
  id: string;
  title: string;
  intervalMonths: number;
  hazardous: boolean;
  talkRequired: boolean;
  paperRequired: boolean;
  videoUrl: string | null;
}

/** Name und Regeln eines Themas, neu oder ändern. */
export function TopicForm({ topic }: { topic?: TopicRules }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    topic ? updateTopicAction.bind(null, topic.id) : createTopicAction,
    null,
  );
  const [hazardous, setHazardous] = useState(topic?.hazardous ?? false);
  const [talk, setTalk] = useState(topic?.talkRequired ?? true);
  return (
    <form
      action={action}
      onSubmit={keepInput(action, pending)}
      className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}
    >
      <Field label="Thema" hint="Zum Beispiel: Leitern und Tritte.">
        <input
          name="title"
          required
          maxLength={MAX_TITLE}
          defaultValue={topic?.title}
          autoComplete="off"
          className={inputClass}
        />
      </Field>
      <Field
        label="Wiederholen alle … Monate"
        hint="Mindestens einmal im Jahr. Für Personen unter 18 stellen Sie beim Zuweisen höchstens 6 Monate ein."
      >
        <input
          name="intervalMonths"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_INTERVAL}
          required
          defaultValue={topic?.intervalMonths ?? 12}
          className={inputClass}
        />
      </Field>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 font-semibold">Regeln</legend>
        <Check
          name="hazardous"
          label="Gefahrstoffe"
          hint="Das Gespräch ist dann immer nötig."
          checked={hazardous}
          onChange={setHazardous}
        />
        <Check
          name="talkRequired"
          label="Gespräch nötig"
          hint="Eine unterweisende Person bestätigt es, danach wird unterschrieben."
          checked={talk || hazardous}
          locked={hazardous}
          onChange={setTalk}
        />
        <Check
          name="paperRequired"
          label="Zusätzlich Unterschrift auf Papier"
          hint="Die Übersicht zeigt, wo die unterschriebene Liste noch fehlt."
          defaultChecked={topic?.paperRequired}
        />
      </fieldset>
      <Field
        label="Video im Internet (freiwillig)"
        hint="Öffnet sich außerhalb von MalerHub. Der Anbieter sieht dann die Internetadresse des Geräts."
      >
        <input
          name="videoUrl"
          type="url"
          inputMode="url"
          maxLength={500}
          placeholder="https://"
          defaultValue={topic?.videoUrl ?? ""}
          autoComplete="off"
          className={inputClass}
        />
      </Field>
      <Button type="submit" busy={pending}>
        {pending ? "Wird gespeichert …" : topic ? "Speichern" : "Thema anlegen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && <Notice tone="success">Gespeichert.</Notice>}
    </form>
  );
}

function Check({
  name,
  label,
  hint,
  locked = false,
  onChange,
  ...input
}: {
  name: string;
  label: string;
  hint: string;
  /** Fest angekreuzt: bleibt lesbar und wird mitgeschickt (der Server erzwingt es ohnehin). */
  locked?: boolean;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-14 items-start gap-3 py-2">
      <input
        type="checkbox"
        name={name}
        aria-disabled={locked || undefined}
        className={cn(checkboxClass, "mt-0.5", locked && "opacity-60")}
        onChange={(e) => !locked && onChange?.(e.target.checked)}
        {...input}
      />
      <span className="flex flex-col">
        <span className="text-lg">{label}</span>
        <span className="text-base text-muted">{hint}</span>
      </span>
    </label>
  );
}
