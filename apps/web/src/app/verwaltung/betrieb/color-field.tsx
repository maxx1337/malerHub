import { useId } from "react";
import { focusRing } from "@/lib/card";
import { cn } from "@/lib/utils";

/** Hintergrundfarbe des App-Symbols mit sichtbarem Farbwert. `stacked`: Beschriftung darüber. */
export function ColorField({
  value,
  onChange,
  stacked = false,
}: {
  value: string;
  onChange: (value: string) => void;
  stacked?: boolean;
}) {
  const id = useId();
  const label = (
    <label htmlFor={id} className="font-semibold">
      Hintergrundfarbe
    </label>
  );
  return (
    <div className="flex flex-col gap-1">
      {stacked && label}
      <div className="flex items-center gap-3">
        <input
          id={id}
          type="color"
          value={value}
          onChange={(e) => onChange(e.currentTarget.value)}
          className={cn(
            "h-14 w-16 shrink-0 cursor-pointer rounded-xl border border-line-strong bg-surface p-2",
            focusRing,
          )}
        />
        <div className="flex flex-col">
          {!stacked && label}
          <span className="text-base text-muted">{value}</span>
        </div>
      </div>
    </div>
  );
}
