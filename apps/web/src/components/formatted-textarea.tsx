"use client";
import { Toolbar } from "@base-ui/react/toolbar";
import { Bold, Heading, Italic, List, ListOrdered } from "lucide-react";
import { type KeyboardEvent, useDeferredValue, useId, useRef, useState } from "react";
import { FormattedText } from "@/components/formatted-text";
import { continueBullets, type TextEdit, toggleInline, toggleLines } from "@/lib/markdown-edit";

type Edit = (value: string, start: number, end: number) => TextEdit | null;

const TOOLS: { label: string; icon: typeof Bold; edit: Edit }[] = [
  { label: "Überschrift", icon: Heading, edit: (v, s, e) => toggleLines(v, s, e, "heading") },
  { label: "Fett", icon: Bold, edit: (v, s, e) => toggleInline(v, s, e, "bold") },
  { label: "Kursiv", icon: Italic, edit: (v, s, e) => toggleInline(v, s, e, "italic") },
  { label: "Liste", icon: List, edit: (v, s, e) => toggleLines(v, s, e, "bullets") },
  { label: "Nummern", icon: ListOrdered, edit: (v, s, e) => toggleLines(v, s, e, "numbers") },
];

/** Textfeld mit Knöpfen zum Formatieren und Vorschau. Gespeichert wird Markdown (`FormattedText`). */
export function FormattedTextarea({
  label,
  name,
  hint,
  defaultValue = "",
  maxLength,
  rows = 8,
}: {
  label: string;
  name: string;
  hint?: string;
  defaultValue?: string;
  maxLength: number;
  rows?: number;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(defaultValue);
  const preview = useDeferredValue(value);

  function apply(edit: Edit): boolean {
    const el = field.current;
    const change = el && edit(el.value, el.selectionStart, el.selectionEnd);
    if (!change) return false;
    if (el.value.length - (change.to - change.from) + change.insert.length > maxLength) return false;
    el.focus();
    el.setSelectionRange(change.from, change.to);
    // Veraltet, aber der einzige Weg, bei dem „Rückgängig“ (Strg+Z) die Formatierung kennt.
    const done =
      change.insert === ""
        ? change.from === change.to || document.execCommand("delete")
        : document.execCommand("insertText", false, change.insert);
    if (!done) {
      el.setRangeText(change.insert, change.from, change.to, "end");
      setValue(el.value);
    }
    el.setSelectionRange(change.selectFrom, change.selectTo);
    return true;
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (apply(continueBullets)) e.preventDefault();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    const format = { b: "bold", i: "italic" }[e.key.toLowerCase()];
    if (format !== "bold" && format !== "italic") return;
    e.preventDefault();
    apply((v, s, end) => toggleInline(v, s, end, format));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        <div className="rounded-xl border border-line-strong bg-surface focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-accent">
          <Toolbar.Root
            aria-label="Formatierung"
            aria-controls={id}
            className="flex flex-wrap gap-1 border-b border-line p-1"
          >
            {TOOLS.map(({ label: name, icon: Icon, edit }) => (
              <Toolbar.Button
                key={name}
                onClick={() => apply(edit)}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-lg px-2 text-base sm:px-3 font-semibold hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-3 focus-visible:outline-accent"
              >
                <Icon aria-hidden="true" className="size-5" strokeWidth={2} />
                {name}
              </Toolbar.Button>
            ))}
          </Toolbar.Root>
          <textarea
            ref={field}
            id={id}
            name={name}
            required
            rows={rows}
            maxLength={maxLength}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            aria-describedby={hint ? `${id}-hint` : undefined}
            className="block w-full rounded-b-xl bg-surface px-4 py-3 text-lg outline-none"
          />
        </div>
        {hint && (
          <p id={`${id}-hint`} className="text-base text-muted">
            {hint}
          </p>
        )}
      </div>
      {preview.trim() !== "" && (
        <section
          aria-labelledby={`${id}-preview`}
          className="flex flex-col gap-2 rounded-xl bg-surface-2 p-4"
        >
          <h2 id={`${id}-preview`} className="text-base font-semibold text-muted">
            Vorschau
          </h2>
          <FormattedText text={preview} />
        </section>
      )}
    </div>
  );
}
