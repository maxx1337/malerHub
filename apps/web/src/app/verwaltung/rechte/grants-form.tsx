"use client";
import type { GrantablePermission } from "@malerhub/db";
import { Lock } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import type { GrantsState } from "./actions";

export interface GrantOption {
  permission: GrantablePermission;
  label: string;
  hint: string;
  /** Wird von diesen Rechten eingeschlossen (z. B. Sehen von Erledigen). */
  impliedBy: GrantablePermission[];
}

/**
 * Checkboxen für freischaltbare Rechte. `inherited` sind schon über die Rolle freigeschaltet
 * (angehakt, nicht änderbar). Eingeschlossene Rechte werden mit angehakt.
 */
export function GrantsForm({
  action,
  options,
  initial,
  inherited = [],
  legend,
}: {
  action: (state: GrantsState, form: FormData) => Promise<GrantsState>;
  options: GrantOption[];
  initial: GrantablePermission[];
  inherited?: GrantablePermission[];
  legend: string;
}) {
  const base = useId();
  const [state, formAction, pending] = useActionState<GrantsState, FormData>(action, null);
  const [checked, setChecked] = useState<Set<GrantablePermission>>(new Set(initial));
  const toggle = (p: GrantablePermission, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(p);
    else next.delete(p);
    setChecked(next);
  };
  return (
    <form action={formAction} onSubmit={keepInput(formAction, pending)} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-1">
        <legend className="sr-only">{legend}</legend>
        {options.map((o) => {
          const viaRole = inherited.includes(o.permission);
          const implied = o.impliedBy.some((p) => checked.has(p) || inherited.includes(p));
          const locked = viaRole || implied;
          const id = `${base}-${o.permission}`;
          return (
            <div key={o.permission} className="flex min-h-14 items-start gap-3 py-2">
              <input
                id={id}
                type="checkbox"
                name="permission"
                value={o.permission}
                checked={locked || checked.has(o.permission)}
                disabled={locked}
                onChange={(e) => toggle(o.permission, e.currentTarget.checked)}
                aria-describedby={`${id}-hint`}
                className="mt-1 size-6 shrink-0 accent-accent"
              />
              <div className="flex flex-col">
                <label htmlFor={id} className="text-lg font-semibold">
                  {o.label}
                </label>
                <span id={`${id}-hint`} className="flex items-start gap-1.5 text-base text-muted">
                  {/* Nicht änderbar: Schloss und Text, nicht nur der graue Haken. */}
                  {locked && <Lock aria-hidden="true" className="mt-1 size-4 shrink-0" />}
                  {viaRole ? "Schon über die Rolle freigeschaltet." : implied ? "Eingeschlossen." : o.hint}
                </span>
              </div>
            </div>
          );
        })}
      </fieldset>
      <Button type="submit" variant="secondary" disabled={pending} className="sm:self-start">
        {pending ? "Wird gespeichert …" : "Speichern"}
      </Button>
      {state?.ok === true && <Notice tone="success">Gespeichert. Gilt ab dem nächsten Seitenaufruf.</Notice>}
      {state?.ok === false && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
