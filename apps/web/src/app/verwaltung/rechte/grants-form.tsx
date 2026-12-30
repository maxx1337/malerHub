"use client";
import type { GrantablePermission } from "@malerhub/db";
import { Link2, Lock, Minus, Plus, Users } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { checkboxClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { StatusChip } from "@/components/status-chip";
import { Button, Notice } from "@/components/ui";
import { type GrantRule, type GrantState, grantChanges, grantState, isGranted } from "@/lib/grant-state";
import { cn } from "@/lib/utils";
import type { GrantsState } from "./actions";

export interface GrantOption extends GrantRule {
  label: string;
  hint: string;
}

/** Kennzeichnung neben dem Recht; ohne Eintrag genügt der Haken. */
const STATE_CHIP: Partial<Record<GrantState, React.ReactNode>> = {
  base: (
    <StatusChip tone="neutral" icon={Lock}>
      Grundrecht
    </StatusChip>
  ),
  role: (
    <StatusChip tone="neutral" icon={Users}>
      Über Rolle
    </StatusChip>
  ),
  implied: (
    <StatusChip tone="neutral" icon={Link2}>
      Eingeschlossen
    </StatusChip>
  ),
  added: (
    <StatusChip tone="info" icon={Plus}>
      Neu ausgewählt
    </StatusChip>
  ),
  removed: (
    <StatusChip tone="wait" icon={Minus}>
      Wird entfernt
    </StatusChip>
  ),
};

/**
 * Checkboxen für freischaltbare Rechte. Grundrechte, geerbte und eingeschlossene Rechte sind angehakt und
 * nicht änderbar. Vor dem Speichern steht unten, was sich für wen ändert.
 */
export function GrantsForm({
  action,
  options,
  initial,
  base = [],
  inherited = [],
  legend,
  scope,
}: {
  action: (state: GrantsState, form: FormData) => Promise<GrantsState>;
  options: GrantOption[];
  /** Zuletzt gespeichert, ohne eingeschlossene. */
  initial: GrantablePermission[];
  base?: GrantablePermission[];
  inherited?: GrantablePermission[];
  legend: string;
  /** Für wen die Änderung gilt. */
  scope: string;
}) {
  const id = useId();
  const [state, formAction, pending] = useActionState<GrantsState, FormData>(action, null);
  const [checked, setChecked] = useState<ReadonlySet<GrantablePermission>>(new Set(initial));
  const selection = { checked, saved: initial, base, inherited };
  const { added, removed } = grantChanges(options, selection);
  // Auch ohne neue Wirkung speicherbar, z. B. ein Recht, das die Rolle inzwischen selbst hat.
  const dirty = checked.size !== initial.length || initial.some((p) => !checked.has(p));
  const toggle = (p: GrantablePermission, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(p);
    else next.delete(p);
    setChecked(next);
  };
  return (
    <form action={formAction} onSubmit={keepInput(formAction, pending)} className="mt-3 flex flex-col gap-4">
      <fieldset className="flex flex-col divide-y divide-line">
        <legend className="sr-only">{legend}</legend>
        {options.map((o) => {
          const current = grantState(o, selection);
          const locked = current === "base" || current === "role" || current === "implied";
          const fieldId = `${id}-${o.permission}`;
          return (
            <div key={o.permission} className="flex min-h-14 items-start gap-3 py-3">
              <input
                id={fieldId}
                type="checkbox"
                name="permission"
                value={o.permission}
                checked={isGranted(current)}
                disabled={locked}
                onChange={(e) => toggle(o.permission, e.currentTarget.checked)}
                aria-describedby={`${fieldId}-hint`}
                className={`mt-0.5 ${checkboxClass}`}
              />
              <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="flex min-w-0 flex-1 basis-60 flex-col">
                  <label htmlFor={fieldId} className="text-lg leading-snug font-semibold">
                    {o.label}
                  </label>
                  <span id={`${fieldId}-hint`} className="text-base text-muted">
                    {o.hint}
                  </span>
                </div>
                {STATE_CHIP[current]}
              </div>
            </div>
          );
        })}
      </fieldset>
      {dirty && (
        <Notice>
          <p className="font-semibold">Das ändert sich beim Speichern</p>
          {added.length > 0 && <p>Neu: {added.map((o) => o.label).join(", ")}</p>}
          {removed.length > 0 && <p>Entfällt: {removed.map((o) => o.label).join(", ")}</p>}
          {added.length + removed.length === 0 && <p>Keine neuen Rechte, sie bestehen schon anders.</p>}
          <p>{scope}</p>
        </Notice>
      )}
      <div
        className={cn(
          "flex flex-col gap-3 sm:flex-row sm:justify-end",
          // Lange Liste: mit offener Änderung bleiben die Knöpfe sichtbar, am Handy über der Navigation.
          dirty &&
            "sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 border-t border-line bg-surface py-3 xl:bottom-0",
        )}
      >
        {dirty && (
          <Button
            variant="secondary"
            busy={pending}
            onClick={() => setChecked(new Set(initial))}
            className="sm:w-auto"
          >
            Verwerfen
          </Button>
        )}
        <Button type="submit" busy={pending} className="sm:w-auto">
          {pending ? "Wird gespeichert …" : "Speichern"}
        </Button>
      </div>
      {state?.ok === true && !dirty && (
        <Notice tone="success">Gespeichert. Gilt ab dem nächsten Seitenaufruf.</Notice>
      )}
      {state?.ok === false && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
