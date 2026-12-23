"use client";
import { useActionState, useEffect, useRef } from "react";
import { Field, inputClass } from "@/components/form";
import { keepInput } from "@/components/keep-input";
import { Button, Notice } from "@/components/ui";
import type { OperatorResult } from "./actions";

/** Formular der Betreiber-Oberfläche: zeigt Ergebnis und ggf. einmalig ein Geheimnis (Schlüssel/Link). */
export function OperatorForm({
  action,
  submitLabel,
  variant,
  children,
}: {
  action: (prev: OperatorResult | null, form: FormData) => Promise<OperatorResult>;
  submitLabel: string;
  variant?: "primary" | "secondary";
  children?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  // Nach Erfolg leeren (Schlüssel, Geheimnisse), nach einem Fehler bleiben die Eingaben.
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={keepInput(formAction, pending)}
      className="flex flex-col gap-4"
    >
      {children}
      <Button type="submit" variant={variant} busy={pending}>
        {pending ? "Bitte warten …" : submitLabel}
      </Button>
      {state && (
        <Notice tone={state.ok ? "success" : "error"}>
          <p>{state.message}</p>
          {state.ok && state.secret && (
            <code className="mt-2 block break-all rounded-lg bg-surface p-3 text-base select-all" data-secret>
              {state.secret}
            </code>
          )}
        </Notice>
      )}
    </form>
  );
}

export function TextField({
  label,
  hint,
  ...props
}: React.ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <input autoComplete="off" className={inputClass} {...props} />
    </Field>
  );
}
