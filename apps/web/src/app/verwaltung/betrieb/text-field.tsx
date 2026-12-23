import { type ComponentProps, useId } from "react";
import { inputClass } from "@/components/form";

/**
 * Textfeld mit Zeichenzähler (`counter`) und Fehler am Feld. Eigene Beschriftung statt `Field`, damit
 * Zähler und Fehler nicht Teil des Feldnamens werden.
 */
export function TextField({
  label,
  error,
  counter = false,
  value,
  maxLength,
  ...props
}: ComponentProps<"input"> & {
  label: string;
  error?: string;
  counter?: boolean;
  value: string;
  maxLength: number;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        {counter && (
          <span aria-hidden="true" className="text-base text-muted tabular-nums">
            {value.length} / {maxLength}
          </span>
        )}
      </div>
      <input
        id={id}
        value={value}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={inputClass}
        {...props}
      />
      {error && (
        <span id={`${id}-error`} className="text-base font-semibold text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
