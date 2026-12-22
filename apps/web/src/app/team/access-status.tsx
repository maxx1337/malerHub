import { Check, Clock, LockKeyhole, type LucideIcon } from "lucide-react";
import { StatusChip, type StatusTone } from "@/components/status-chip";

const states = {
  ready: { label: "Zugang eingerichtet", icon: Check, tone: "ok" },
  missing: { label: "Noch kein Zugang", icon: Clock, tone: "wait" },
  locked: { label: "Gesperrt", icon: LockKeyhole, tone: "danger" },
} as const satisfies Record<string, { label: string; icon: LucideIcon; tone: StatusTone }>;

function StatusBadge({ state }: { state: keyof typeof states }) {
  const { label, icon, tone } = states[state];
  return (
    <StatusChip tone={tone} icon={icon}>
      {label}
    </StatusChip>
  );
}

/**
 * Sperre und Zugang sind zwei getrennte Angaben und stehen beide da, wenn beide gelten.
 * `hasLogin` ist `null`, wenn die angemeldete Person den Zugang nicht sehen darf (Geschäftsführung).
 */
export function AccessStatus({ disabled, hasLogin }: { disabled: boolean; hasLogin: boolean | null }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      {disabled && <StatusBadge state="locked" />}
      {hasLogin !== null && <StatusBadge state={hasLogin ? "ready" : "missing"} />}
    </div>
  );
}
