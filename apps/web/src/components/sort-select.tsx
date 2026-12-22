"use client";
import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/utils";

/**
 * Sortierauswahl für Listen ohne Tabellenkopf (Handy, Tablet): dieselben Ziele wie die Spaltenköpfe.
 * Antippen oder Anklicken sortiert sofort. Wer mit den Pfeiltasten blättert, sortiert erst mit Enter
 * oder beim Verlassen (WCAG 3.2.2).
 */
export function SortSelect({
  value,
  options,
  className,
}: {
  value: string;
  options: { value: string; label: string; spoken: string; href: string }[];
  className?: string;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState(value);
  const [pending, startTransition] = useTransition();
  const byKeyboard = useRef(false);
  useEffect(() => setPicked(value), [value]);

  const go = (next: string) => {
    const target = options.find((o) => o.value === next);
    if (target && next !== value) startTransition(() => router.push(target.href, { scroll: false }));
  };
  const current = options.find((o) => o.value === picked);
  return (
    // Sichtbar ist nur die gewählte Sortierung (so schmal wie ihr Text); darüber liegt unsichtbar die
    // native Auswahl, damit Android und iPhone ihre gewohnte Liste zeigen.
    <span
      className={cn(
        "relative inline-flex min-h-12 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-base font-semibold text-fg has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
        pending && "opacity-60",
        className,
      )}
    >
      <span aria-hidden="true">{current?.label}</span>
      <ChevronDown aria-hidden="true" className="size-5 shrink-0" />
      <select
        aria-label={`Sortierung: ${current?.spoken}`}
        aria-busy={pending || undefined}
        value={picked}
        onPointerDown={() => {
          byKeyboard.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            byKeyboard.current = false;
            go(picked);
          } else if (e.key !== "Tab") byKeyboard.current = true;
        }}
        onBlur={() => {
          // Nur nach dem Blättern mit der Tastatur, sonst ist die Wahl schon unterwegs.
          if (byKeyboard.current) go(picked);
          byKeyboard.current = false;
        }}
        onChange={(e) => {
          setPicked(e.target.value);
          if (!byKeyboard.current) go(e.target.value);
        }}
        className="absolute inset-0 size-full cursor-pointer appearance-none bg-surface text-fg opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}
