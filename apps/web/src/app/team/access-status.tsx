import { Check, Clock, LockKeyhole, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const states = {
  ready: { label: "Zugang eingerichtet", Icon: Check, className: "bg-state-ok-subtle text-state-ok" },
  missing: { label: "Noch kein Zugang", Icon: Clock, className: "bg-state-wait-subtle text-state-wait" },
  locked: { label: "Gesperrt", Icon: LockKeyhole, className: "bg-state-locked-subtle text-state-locked" },
} as const satisfies Record<string, { label: string; Icon: LucideIcon; className: string }>;

function StatusBadge({ state }: { state: keyof typeof states }) {
  const { label, Icon, className } = states[state];
  return (
    <span
      className={cn(
        "inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.9375rem] font-semibold",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
      {label}
    </span>
  );
}

/**
 * Sperre und Zugang sind zwei getrennte Angaben und stehen beide da, wenn beide gelten.
 * `hasLogin` ist `null`, wenn die angemeldete Person den Zugang nicht sehen darf (Geschäftsführung).
 */
export function AccessStatus({ disabled, hasLogin }: { disabled: boolean; hasLogin: boolean | null }) {
  return (
    <div className="flex flex-col items-end gap-1.5 @tablet:items-start">
      {disabled && <StatusBadge state="locked" />}
      {hasLogin !== null && <StatusBadge state={hasLogin ? "ready" : "missing"} />}
    </div>
  );
}
