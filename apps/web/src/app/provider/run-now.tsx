"use client";
import { Play } from "lucide-react";
import { useActionState } from "react";
import type { OperatorResult } from "./actions";

/** Kleiner Knopf „Ausführen“ für eine Tabellenzeile, Ergebnis direkt daneben (ADR 0033). */
export function RunNowButton({
  action,
  queue,
}: {
  action: (prev: OperatorResult | null, form: FormData) => Promise<OperatorResult>;
  queue: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="flex flex-col items-start gap-1">
      <button
        type="submit"
        disabled={pending}
        aria-label={`${queue} ausführen`}
        className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap rounded-xl border-2 border-line-strong bg-surface px-3 text-base font-semibold hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
      >
        <Play aria-hidden="true" className="size-4" strokeWidth={2.5} />
        {pending ? "Bitte warten …" : "Ausführen"}
      </button>
      <span role="status" className={state?.ok === false ? "text-base text-danger" : "text-base text-muted"}>
        {state?.message}
      </span>
    </form>
  );
}
