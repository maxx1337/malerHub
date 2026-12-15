"use client";
import { useActionState } from "react";
import { type ActionState, setStatusAction } from "@/app/meldungen/actions";
import { Button, Notice } from "@/components/ui";

/** „Erledigt“ bzw. „Wieder öffnen“ für eine Meldung. */
export function StatusButton({ reportId, done }: { reportId: string; done: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setStatusAction, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="done" value={done ? "1" : "0"} />
      <Button type="submit" variant={done ? "primary" : "secondary"} disabled={pending}>
        {done ? "Erledigt" : "Wieder öffnen"}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}
