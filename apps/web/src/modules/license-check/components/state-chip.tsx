import { cn } from "@/lib/utils";
import { type CheckState, STATE_LABEL } from "../domain";

export type ChipState = CheckState | "none";

const TONE: Record<ChipState, string> = {
  open: "bg-surface-2 text-fg",
  rejected: "bg-warning-subtle text-fg",
  submitted: "bg-accent-subtle text-fg",
  approved: "bg-success-subtle text-success",
  overdue: "bg-danger-subtle text-danger",
  none: "bg-surface-2 text-fg",
};

export const stateText = (state: ChipState, short = false) =>
  state === "none"
    ? "Noch keine Kontrolle"
    : short && state === "rejected"
      ? "Abgelehnt"
      : STATE_LABEL[state];

/** Stand einer Kontrolle als Chip (Text und Farbe, nie nur Farbe). */
export function StateChip({
  state,
  short,
  className,
}: {
  state: ChipState;
  short?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("rounded-full px-3 py-1 font-semibold", TONE[state], className)}>
      {stateText(state, short)}
    </span>
  );
}
