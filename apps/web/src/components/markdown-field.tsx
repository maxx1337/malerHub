"use client";
import { Toolbar } from "@base-ui/react/toolbar";
import { Bold, Heading, Italic, Link2, List, ListOrdered, type LucideIcon } from "lucide-react";
import { type KeyboardEvent, useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { focusRing } from "@/lib/card";
import { hasFormatting } from "@/lib/markdown";
import { continueList, type Format, format, type TextEdit } from "@/lib/markdown-edit";
import { cn } from "@/lib/utils";
import { FormattedText } from "./formatted-text";

const TOOLS: { kind: Format; label: string; icon: LucideIcon; keys?: string }[] = [
  { kind: "bold", label: "Fett", icon: Bold, keys: "b" },
  { kind: "italic", label: "Kursiv", icon: Italic, keys: "i" },
  { kind: "heading", label: "Zwischentitel", icon: Heading },
  { kind: "bullets", label: "Liste", icon: List },
  { kind: "numbers", label: "Nummern", icon: ListOrdered },
  { kind: "link", label: "Link", icon: Link2 },
];

/** Ab so vielen freien Zeichen zeigt das Feld, wie viel noch passt. */
const SHOW_REMAINING = 200;

/**
 * Mehrzeiliges Textfeld mit Knöpfen zum Formatieren und Vorschau. Gespeichert wird Markdown
 * (lib/markdown.ts), Anzeige überall mit `FormattedText`.
 */
export function MarkdownField({
  name,
  label,
  hint,
  required,
  maxLength,
  defaultValue = "",
}: {
  name: string;
  label: string;
  hint?: string;
  required?: boolean;
  maxLength: number;
  defaultValue?: string;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [tooLong, setTooLong] = useState(false);
  const shown = useDeferredValue(value);
  const formatted = useMemo(() => hasFormatting(shown), [shown]);
  const remaining = maxLength - value.length;

  function apply(next: TextEdit) {
    const area = field.current;
    if (!area) return;
    area.focus();
    if (next.value.length > maxLength) {
      setTooLong(true);
      return;
    }
    replaceText(area, next.value, setValue);
    area.setSelectionRange(next.start, next.end);
  }

  const current = (area: HTMLTextAreaElement): TextEdit => ({
    value: area.value,
    start: area.selectionStart,
    end: area.selectionEnd,
  });

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.altKey) return;
    const area = event.currentTarget;
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey) {
      const tool = TOOLS.find((t) => t.keys === event.key.toLowerCase());
      if (!tool) return;
      event.preventDefault();
      apply(format(tool.kind, current(area)));
    } else if (event.key === "Enter" && !event.shiftKey && area.selectionStart === area.selectionEnd) {
      const next = continueList(area.value, area.selectionStart);
      if (!next) return;
      event.preventDefault();
      apply(next);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`${id}-field`} className="font-semibold">
        {label}
      </label>
      <Toolbar.Root
        aria-label="Formatierung"
        aria-controls={`${id}-field`}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:flex md:flex-wrap"
      >
        {TOOLS.map(({ kind, label: text, icon: Icon, keys }) => (
          <Toolbar.Button
            key={kind}
            aria-keyshortcuts={keys && `Control+${keys.toUpperCase()} Meta+${keys.toUpperCase()}`}
            // Fokus und Auswahl bleiben im Textfeld, die Bildschirmtastatur springt nicht.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => field.current && apply(format(kind, current(field.current)))}
            className={cn(
              "inline-flex min-h-12 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-base font-semibold hover:bg-surface-2",
              focusRing,
            )}
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={2} />
            {text}
          </Toolbar.Button>
        ))}
      </Toolbar.Root>
      <textarea
        ref={field}
        id={`${id}-field`}
        name={name}
        required={required}
        rows={8}
        maxLength={maxLength}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setTooLong(false);
        }}
        onKeyDown={onKeyDown}
        aria-describedby={`${id}-hint`}
        className="w-full rounded-xl border border-line-strong bg-surface px-4 py-3 text-lg"
      />
      <div id={`${id}-hint`} className="flex flex-col gap-1 text-base text-muted">
        {hint && <p>{hint}</p>}
        <p>Zum Formatieren Text markieren und einen Knopf wählen. Nochmal wählen nimmt es zurück.</p>
      </div>
      <p role="status" className={cn("text-base font-semibold", tooLong ? "text-danger" : "text-muted")}>
        {tooLong
          ? "Dafür ist kein Platz mehr. Bitte den Text kürzen."
          : remaining <= SHOW_REMAINING && `Noch ${remaining} Zeichen`}
      </p>
      {formatted && (
        <section aria-labelledby={`${id}-preview`} className="rounded-xl bg-surface-2 p-4">
          <h2 id={`${id}-preview`} className="mb-2 text-base font-semibold text-muted">
            Vorschau
          </h2>
          <FormattedText text={shown} />
        </section>
      )}
    </div>
  );
}

/**
 * Ersetzt nur den geänderten Teil über `insertText`, damit Strg+Z weiter funktioniert. Kann der
 * Browser das nicht, wird der Text direkt gesetzt.
 */
function replaceText(area: HTMLTextAreaElement, next: string, fallback: (value: string) => void) {
  const old = area.value;
  if (old === next) return;
  let start = 0;
  while (start < old.length && old[start] === next[start]) start++;
  let tail = 0;
  while (tail < Math.min(old.length, next.length) - start && old.at(-1 - tail) === next.at(-1 - tail)) tail++;
  area.setSelectionRange(start, old.length - tail);
  const text = next.slice(start, next.length - tail);
  document.execCommand(text ? "insertText" : "delete", false, text);
  if (area.value !== next) flushSync(() => fallback(next));
}
