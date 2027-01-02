"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ComponentProps, type FormEvent, useEffect, useRef, useTransition } from "react";

/** So lange nach dem letzten Tastendruck warten, bis gesucht wird. */
const TYPING_DELAY_MS = 300;

/**
 * Filter und Suche ohne eigenen Knopf: Auswahl und Häkchen wirken sofort, Texteingaben nach einer
 * kurzen Pause (oder mit Enter). Die Adresse wird ersetzt, Fokus und Scrollposition bleiben.
 * Ändert sich die Adresse von außen (z. B. „Filter zurücksetzen“), folgen die Felder.
 */
export function FilterForm({
  action,
  children,
  ...props
}: Omit<ComponentProps<"form">, "action" | "onSubmit" | "onChange" | "ref"> & { action?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const current = useSearchParams().toString();
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Selbst angeforderte Adressen, die noch nicht angekommen sind. */
  const sent = useRef<string[]>([]);
  const shown = useRef(current);

  useEffect(() => {
    if (current === shown.current) return;
    shown.current = current;
    const own = sent.current.indexOf(current);
    if (own >= 0) {
      sent.current.splice(0, own + 1);
      return;
    }
    sent.current = [];
    clearTimeout(timer.current);
    const params = new URLSearchParams(current);
    for (const field of form.current?.elements ?? []) {
      if (field instanceof HTMLInputElement && field.type === "checkbox") {
        field.checked = params.has(field.name);
      } else if (field instanceof HTMLSelectElement) {
        field.value = params.get(field.name) ?? "";
      } else if (field instanceof HTMLInputElement && field.type !== "hidden") {
        field.value = params.get(field.name) ?? "";
      }
    }
  }, [current]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const apply = () => {
    clearTimeout(timer.current);
    if (!form.current) return;
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form.current)) {
      if (typeof value === "string" && value !== "") params.append(name, value);
    }
    const query = params.toString();
    if (query === (sent.current.at(-1) ?? shown.current)) return;
    sent.current.push(query);
    const path = action ?? pathname;
    startTransition(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }));
  };

  const onChange = (e: FormEvent<HTMLFormElement>) => {
    const field = e.target;
    clearTimeout(timer.current);
    if (field instanceof HTMLSelectElement) apply();
    else if (field instanceof HTMLInputElement && field.type === "checkbox") apply();
    else timer.current = setTimeout(apply, TYPING_DELAY_MS);
  };

  return (
    <form
      {...props}
      ref={form}
      action={action}
      aria-busy={pending || undefined}
      onChange={onChange}
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      {children}
    </form>
  );
}
