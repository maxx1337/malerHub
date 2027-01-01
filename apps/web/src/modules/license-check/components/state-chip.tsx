import {
  CircleCheck,
  CircleDashed,
  Clock,
  type LucideIcon,
  RotateCcw,
  Send,
  TriangleAlert,
} from "lucide-react";
import { StatusChip, type StatusTone } from "@/components/status-chip";
import { type CheckState, STATE_LABEL } from "../domain";

export type ChipState = CheckState | "none" | "expired";

const LOOK: Record<ChipState, { tone: StatusTone; icon: LucideIcon }> = {
  open: { tone: "wait", icon: Clock },
  rejected: { tone: "wait", icon: RotateCcw },
  submitted: { tone: "info", icon: Send },
  approved: { tone: "ok", icon: CircleCheck },
  overdue: { tone: "danger", icon: TriangleAlert },
  none: { tone: "neutral", icon: CircleDashed },
  expired: { tone: "danger", icon: TriangleAlert },
};

export const stateText = (state: ChipState, short = false) =>
  state === "none"
    ? "Noch keine Kontrolle"
    : state === "expired"
      ? "Abgelaufen"
      : short && state === "rejected"
        ? "Abgelehnt"
        : STATE_LABEL[state];

/** Stand einer Kontrolle als Plakette (Icon und Text, nie nur Farbe). */
export function StateChip({
  state,
  short,
  issue,
}: {
  state: ChipState;
  short?: boolean;
  /** Offenes Problem trotz Prüfung (`issueLabel`): steht statt „Geprüft“ da, nicht grün. */
  issue?: string;
}) {
  const problem = state === "approved" ? issue : undefined;
  const look = problem ? ({ tone: "wait", icon: TriangleAlert } as const) : LOOK[state];
  return <StatusChip {...look}>{problem ?? stateText(state, short)}</StatusChip>;
}
