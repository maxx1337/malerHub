import { BookOpen, CircleCheck, Clock, MessagesSquare, PenLine } from "lucide-react";
import { StatusChip } from "@/components/status-chip";
import type { TrainingState } from "../domain";
import { STATE_LABEL } from "../view";

const LOOK = {
  learn: { tone: "wait", icon: BookOpen },
  talk: { tone: "info", icon: MessagesSquare },
  sign: { tone: "wait", icon: PenLine },
  done: { tone: "ok", icon: CircleCheck },
} as const;

/** Stand einer Unterweisung. Überfällig geht vor, der offene Schritt steht dann dabei. */
export function StateChip({ state, overdue }: { state: TrainingState; overdue: boolean }) {
  if (overdue) {
    return (
      <StatusChip tone="danger" icon={Clock}>
        {state === "learn" ? "überfällig" : `überfällig, ${STATE_LABEL[state]}`}
      </StatusChip>
    );
  }
  return (
    <StatusChip tone={LOOK[state].tone} icon={LOOK[state].icon}>
      {STATE_LABEL[state]}
    </StatusChip>
  );
}
