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
  compact,
}: {
  reportId: string;
  target: Target;
  label: string;
  variant: "primary" | "secondary";
  withReply?: boolean;
  compact?: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setStatusAction, null);
  return (
    <form action={action} className={compact ? "flex min-w-36 flex-1 flex-col gap-2" : "flex flex-col gap-2"}>
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="status" value={target} />
      {withReply && (
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Antwort an die Baustelle (freiwillig)</span>
          <textarea name="reply" maxLength={MAX_REPLY_LENGTH} rows={2} className={field} />
        </label>
      )}
      <Button
        type="submit"
        variant={variant}
        disabled={pending}
        className={compact ? "min-h-12 px-3 text-base" : undefined}
      >
        {label}
      </Button>
      {state && !state.ok && <Notice tone="error">{state.message}</Notice>}
    </form>
  );
}

/** Aktionen je Status: offen → „In Arbeit nehmen“ / „Erledigt“; in Arbeit → „Erledigt“ / „Zurück auf offen“; erledigt → „Wieder öffnen“. */
export function StatusButton({
  reportId,
  status,
  compact = false,
}: {
  reportId: string;
  status: Target;
  /** Tafel: Knöpfe nebeneinander, „Erledigt“ ohne Antwortfeld (die Antwort gibt es in der Detailansicht). */
  compact?: boolean;
}) {
  return (
    <div className={compact ? "flex flex-wrap items-start gap-2" : "flex flex-col gap-3"}>
      {status === "open" && (
        <StatusForm
          reportId={reportId}
          target="in_progress"
          label="In Arbeit nehmen"
          variant="secondary"
          compact={compact}
        />
      )}
      {status !== "done" && (
        <StatusForm
          reportId={reportId}
          target="done"
          label="Erledigt"
          variant="primary"
          withReply={!compact}
          compact={compact}
        />
      )}
      {status === "in_progress" && (
        <StatusForm
          reportId={reportId}
          target="open"
          label="Zurück auf offen"
          variant="secondary"
          compact={compact}
        />
      )}
      {status === "done" && (
        <StatusForm
          reportId={reportId}
          target="open"
          label="Wieder öffnen"
          variant="secondary"
          compact={compact}
        />
      )}
    </div>
  );
}
