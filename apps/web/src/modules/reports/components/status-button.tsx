"use client";
import { useActionState } from "react";
import { type ActionState, setStatusAction } from "@/app/meldungen/actions";
import { Button, Notice } from "@/components/ui";
import { MAX_REPLY_LENGTH } from "../domain";

const field = "min-h-14 w-full rounded-xl border-2 border-line-strong bg-surface px-4 py-3 text-lg";

type Target = "open" | "in_progress" | "done";

/** Ein Formular je Zielstatus; „Erledigt“ mit freiwilliger Antwort an die meldende Person. */
function StatusForm({
  reportId,
  target,
  label,
  variant,
  withReply,
}: {
  reportId: string;
  target: Target;
  label: string;
  variant: "primary" | "secondary";
  withReply?: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setStatusAction, null);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="status" value={target} />
      {withReply && (
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Antwort an die Baustelle (freiwillig)</span>
          <textarea name="reply" maxLength={MAX_REPLY_LENGTH} rows={2} className={field} />
        </label>
      )}
      <Button type="submit" variant={variant} disabled={pending}>
        {label}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

/** Aktionen je Status: offen → „In Arbeit nehmen“ / „Erledigt“; in Arbeit → „Erledigt“ / „Zurück auf offen“; erledigt → „Wieder öffnen“. */
export function StatusButton({ reportId, status }: { reportId: string; status: Target }) {
  return (
    <div className="flex flex-col gap-3">
      {status === "open" && (
        <StatusForm reportId={reportId} target="in_progress" label="In Arbeit nehmen" variant="secondary" />
      )}
      {status !== "done" && (
        <StatusForm reportId={reportId} target="done" label="Erledigt" variant="primary" withReply />
      )}
      {status === "in_progress" && (
        <StatusForm reportId={reportId} target="open" label="Zurück auf offen" variant="secondary" />
      )}
      {status === "done" && (
        <StatusForm reportId={reportId} target="open" label="Wieder öffnen" variant="secondary" />
      )}
    </div>
  );
}
