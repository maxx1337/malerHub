"use client";
import { Check, type LucideIcon, Play, RotateCcw } from "lucide-react";
import { useActionState, useState } from "react";
import { type ActionState, setStatusAction } from "@/app/meldungen/actions";
import { Button, Notice } from "@/components/ui";
import { MAX_REPLY_LENGTH } from "../domain";

const field = "min-h-14 w-full rounded-xl border border-line-strong bg-surface px-4 py-3 text-lg";

type Target = "open" | "in_progress" | "done";

/** Ein Formular je Zielstatus; „Erledigt“ mit freiwilliger Antwort an die meldende Person. */
function StatusForm({
  reportId,
  target,
  label,
  icon: Icon,
  variant,
  withReply,
  compact,
}: {
  reportId: string;
  target: Target;
  label: string;
  icon: LucideIcon;
  variant: "primary" | "secondary";
  withReply?: boolean;
  compact?: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(setStatusAction, null);
  // Eigener Zustand: React leert Formulare nach jeder Aktion, bei einem Fehler soll der Text bleiben.
  const [reply, setReply] = useState("");
  return (
    <form
      action={action}
      className={
        compact
          ? "flex min-w-36 flex-1 flex-col gap-2"
          : withReply
            ? "flex basis-full flex-col gap-2"
            : "flex flex-1 flex-col gap-2 md:flex-none"
      }
    >
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="status" value={target} />
      {withReply && (
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Antwort an die Baustelle (freiwillig)</span>
          <textarea
            name="reply"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            maxLength={MAX_REPLY_LENGTH}
            rows={2}
            className={field}
          />
        </label>
      )}
      <Button
        type="submit"
        variant={variant}
        disabled={pending}
        className={compact ? "min-h-12 px-3 text-base" : "md:w-auto md:self-end"}
      >
        <Icon aria-hidden="true" className="size-5 shrink-0" />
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
  before,
}: {
  reportId: string;
  status: Target;
  /** Tafel: Knöpfe nebeneinander, „Erledigt“ ohne Antwortfeld (die Antwort gibt es in der Detailansicht). */
  compact?: boolean;
  /** Weitere Aktion vor den Statusknöpfen, in derselben Reihe („Erinnern“). */
  before?: React.ReactNode;
}) {
  return (
    <div className={compact ? "flex flex-wrap items-start gap-2" : "flex flex-wrap items-start gap-3"}>
      {before}
      {status === "open" && (
        <StatusForm
          reportId={reportId}
          target="in_progress"
          label="In Arbeit nehmen"
          icon={Play}
          variant="primary"
          compact={compact}
        />
      )}
      {status !== "done" && (
        <StatusForm
          reportId={reportId}
          target="done"
          label="Erledigt"
          icon={Check}
          // Eine Hauptaktion je Status: offen „In Arbeit nehmen“, in Arbeit „Erledigt“.
          variant={status === "in_progress" ? "primary" : "secondary"}
          withReply={!compact}
          compact={compact}
        />
      )}
      {status === "in_progress" && (
        <StatusForm
          reportId={reportId}
          target="open"
          label="Zurück auf offen"
          icon={RotateCcw}
          variant="secondary"
          compact={compact}
        />
      )}
      {status === "done" && (
        <StatusForm
          reportId={reportId}
          target="open"
          label="Wieder öffnen"
          icon={RotateCcw}
          variant="secondary"
          compact={compact}
        />
      )}
    </div>
  );
}
