"use client";
import { useActionState } from "react";
import { type ActionState, setStatusAction } from "@/app/meldungen/actions";
import { Button, Notice } from "@/components/ui";
import { MAX_REPLY_LENGTH } from "../domain";

const field = "min-h-14 w-full rounded-xl border-2 border-line-strong bg-surface px-4 py-3 text-lg";

/** „Erledigt“ (mit freiwilliger Antwort an die meldende Person) bzw. „Wieder öffnen“. */
export function StatusButton({ reportId, done }: { reportId: string; done: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setStatusAction, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="done" value={done ? "1" : "0"} />
      {done && (
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Antwort an die Baustelle (freiwillig)</span>
          <textarea name="reply" maxLength={MAX_REPLY_LENGTH} rows={2} className={field} />
        </label>
      )}
      <Button type="submit" variant={done ? "primary" : "secondary"} disabled={pending}>
        {done ? "Erledigt" : "Wieder öffnen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
