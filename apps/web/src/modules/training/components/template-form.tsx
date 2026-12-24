"use client";
import { CircleCheck } from "lucide-react";
import { useActionState, useState } from "react";
import { type CountState, createFromTemplatesAction } from "@/app/unterweisungen/actions";
import { checkboxClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { StatusChip } from "@/components/status-chip";
import { Button, LinkButton, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";

export interface TemplateChoice {
  id: string;
  title: string;
  detail: string;
  exists: boolean;
}

const topics = (n: number) => (n === 1 ? "1 Thema" : `${n} Themen`);

/** Standardthemen übernehmen: Alles Fehlende ist vorgewählt, Vorhandenes steht nur zur Übersicht da. */
export function TemplateForm({ templates }: { templates: TemplateChoice[] }) {
  const [state, action, pending] = useActionState<CountState, FormData>(createFromTemplatesAction, null);
  // Abgewählte merken: Nach dem Anlegen fallen die neuen Themen von selbst aus der Auswahl.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const open = templates.filter((t) => !t.exists);
  const chosen = open.filter((t) => !excluded.has(t.id)).length;
  const toggle = (id: string, on: boolean) => {
    const next = new Set(excluded);
    if (on) next.delete(id);
    else next.add(id);
    setExcluded(next);
  };
  const row = "flex min-h-14 items-center gap-3 px-4 py-2";
  const selectable = cn(row, "cursor-pointer hover:bg-surface-2");
  const label = (t: TemplateChoice) => (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-lg wrap-anywhere">{t.title}</span>
      <span className="text-base text-muted">{t.detail}</span>
    </span>
  );
  return (
    <form
      action={action}
      onSubmit={keepInput(action, pending)}
      className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}
    >
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-1 font-semibold">Themen</legend>
        <div className="flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line">
          {open.length > 1 && (
            <label className={cn(selectable, "bg-surface-2/60")}>
              <input
                type="checkbox"
                checked={chosen === open.length}
                onChange={(e) => setExcluded(new Set(e.target.checked ? [] : open.map((t) => t.id)))}
                className={checkboxClass}
              />
              <span className="text-lg font-semibold">Alle auswählen</span>
            </label>
          )}
          {templates.map((t) =>
            t.exists ? (
              <div key={t.id} className={cn(row, "flex-wrap")}>
                {label(t)}
                <StatusChip tone="ok" icon={CircleCheck}>
                  schon angelegt
                </StatusChip>
              </div>
            ) : (
              <label key={t.id} className={selectable}>
                <input
                  type="checkbox"
                  name="templates"
                  value={t.id}
                  checked={!excluded.has(t.id)}
                  onChange={(e) => toggle(t.id, e.target.checked)}
                  className={checkboxClass}
                />
                {label(t)}
              </label>
            ),
          )}
        </div>
      </fieldset>
      {open.length > 0 && (
        <Button type="submit" busy={pending} disabled={chosen === 0}>
          {pending ? "Wird angelegt …" : chosen > 0 ? `${topics(chosen)} anlegen` : "Themen anlegen"}
        </Button>
      )}
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && state.data.count > 0 && (
        <Notice tone="success">
          {topics(state.data.count)} als Entwurf angelegt. Jetzt prüfen und veröffentlichen.
        </Notice>
      )}
      {state?.ok && state.data.count === 0 && (
        <Notice>Diese Themen gibt es schon. Es wurde nichts geändert.</Notice>
      )}
      {open.length < templates.length && (
        <LinkButton variant={open.length === 0 ? "primary" : "secondary"} href="/unterweisungen/themen">
          Zu den Themen
        </LinkButton>
      )}
    </form>
  );
}
