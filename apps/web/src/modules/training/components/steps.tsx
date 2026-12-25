import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TrainingState } from "../domain";

/** Schritte einer Unterweisung mit Stand, auch als Text für Screenreader. */
export function Steps({
  state,
  talkRequired,
  quiz,
}: {
  state: TrainingState;
  talkRequired: boolean;
  quiz: boolean;
}) {
  const steps = [
    { id: "learn", label: quiz ? "Lesen und Quiz" : "Lernpaket" },
    ...(talkRequired ? [{ id: "talk", label: "Gespräch" }] : []),
    { id: "sign", label: "Unterschrift" },
  ];
  const current = steps.findIndex((s) => s.id === state);
  return (
    <ol className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Schritte">
      {steps.map((s, i) => {
        const done = i < current;
        return (
          <li
            key={s.id}
            aria-current={i === current ? "step" : undefined}
            className={cn(
              "flex items-center gap-2 text-base",
              i === current ? "font-bold text-fg" : "text-muted",
            )}
          >
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-full border font-semibold tabular-nums",
                i === current
                  ? "border-accent bg-accent text-on-accent"
                  : done
                    ? "border-accent bg-accent-subtle text-accent"
                    : "border-line-strong",
              )}
            >
              {done ? <Check aria-hidden="true" className="size-5" /> : i + 1}
            </span>
            {s.label}
            {done && <span className="sr-only">(erledigt)</span>}
          </li>
        );
      })}
    </ol>
  );
}
