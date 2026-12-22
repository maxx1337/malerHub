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

export type ChipState = CheckState | "none";

const LOOK: Record<ChipState, { tone: StatusTone; icon: LucideIcon }> = {
  open: { tone: "wait", icon: Clock },
  rejected: { tone: "wait", icon: RotateCcw },
  submitted: { tone: "info", icon: Send },
  approved: { tone: "ok", icon: CircleCheck },
  overdue: { tone: "danger", icon: TriangleAlert },
  none: { tone: "neutral", icon: CircleDashed },
};

export const stateText = (state: ChipState, short = false) =>
  state === "none"
    ? "Noch keine Kontrolle"
    : short && state === "rejected"
      ? "Abgelehnt"
      : STATE_LABEL[state];

/** Stand einer Kontrolle als Plakette (Icon und Text, nie nur Farbe). */
export function StateChip({ state, short }: { state: ChipState; short?: boolean }) {
  return <StatusChip {...LOOK[state]}>{stateText(state, short)}</StatusChip>;
}
