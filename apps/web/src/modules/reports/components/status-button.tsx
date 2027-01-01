"use client";
import { Check, type LucideIcon, Play, RotateCcw } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { type ActionState, setStatusAction } from "@/app/meldungen/actions";
import { inputClass } from "@/components/form";
import { Button, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { MAX_REPLY_LENGTH } from "../domain";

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
  const hintId = useId();
  return (
    <form
      action={action}
      className={
        compact
          ? "flex min-w-fit flex-1 basis-36 flex-col gap-2"
          : withReply
            ? // Eigener Block: Feld und der Knopf, der die Antwort mitsendet, gehören sichtbar zusammen.
              "flex basis-full flex-col gap-2 border-t border-line pt-3"
            : "flex flex-1 flex-col gap-2 md:flex-none"
      }
    >
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="status" value={target} />
      {withReply && (
        <label className="flex flex-col gap-1">
          <span className="font-semibold">Antwort an die Baustelle (optional)</span>
          <textarea
            name="reply"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            maxLength={MAX_REPLY_LENGTH}
            rows={2}
            aria-describedby={hintId}
            className={`${inputClass} py-3`}
          />
        </label>
      )}
      {withReply && (
        <p id={hintId} className="text-base text-muted">
          Wird mit „{label}“ an die Baustelle gesendet.
        </p>
      )}
      <Button
        type="submit"
        variant={variant}
        busy={pending}
        // Nie zweizeilig: reicht die Breite nicht, rutscht der Knopf in eine eigene Zeile (`flex-wrap`).
        className={cn("whitespace-nowrap", compact ? "min-h-12 px-3 text-base" : "md:w-auto md:self-end")}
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
  const done = status !== "done" && (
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
  );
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
      {compact && done}
      {status !== "open" && (
        <StatusForm
          reportId={reportId}
          target="open"
          label={status === "done" ? "Wieder öffnen" : "Zurück auf offen"}
          icon={RotateCcw}
          variant="secondary"
          compact={compact}
        />
      )}
      {/* In der Detailansicht zuletzt: der Block mit der Antwort steht unter den anderen Aktionen. */}
      {!compact && done}
    </div>
  );
}
