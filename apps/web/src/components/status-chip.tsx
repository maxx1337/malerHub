import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const tones = {
  ok: "bg-state-ok-subtle text-state-ok",
  wait: "bg-state-wait-subtle text-state-wait",
  danger: "bg-state-locked-subtle text-state-locked",
  info: "bg-info-subtle text-info",
  neutral: "bg-surface-2 text-fg",
} as const;

export type StatusTone = keyof typeof tones;

/**
 * Status-Plakette: immer Icon und Text, die Farbe unterstützt nur (docs/design.md). Ohne `icon` ein Punkt,
 * so sieht „Aktiv“ überall gleich aus. Statusfarben folgen nie der Farbe des Betriebs. Kein Knopf.
 */
export function StatusChip({
  tone,
  icon: Icon,
  children,
}: {
  tone: StatusTone;
  icon?: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-base leading-snug font-semibold",
        tones[tone],
      )}
    >
      {Icon ? (
        <Icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={2.5} />
      ) : (
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-current" />
      )}
      <span className="min-w-0">{children}</span>
    </span>
  );
}
