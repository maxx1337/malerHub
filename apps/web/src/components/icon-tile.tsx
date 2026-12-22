import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const tones = {
  accent: "bg-accent-subtle text-accent",
  danger: "bg-danger-subtle text-danger",
  warning: "bg-warning-subtle text-warning",
  success: "bg-success-subtle text-success",
  neutral: "bg-surface-2 text-muted",
} as const;

export type IconTileTone = keyof typeof tones;

/**
 * Icon auf getönter Fläche am Anfang einer Zeile. Nur Schmuck (`aria-hidden`): Was es bedeutet, steht
 * immer als Text daneben.
 */
export function IconTile({ icon: Icon, tone }: { icon: LucideIcon; tone: IconTileTone }) {
  return (
    <span
      aria-hidden="true"
      className={cn("flex size-12 shrink-0 items-center justify-center rounded-lg", tones[tone])}
    >
      <Icon className="size-6" strokeWidth={2} />
    </span>
  );
}
