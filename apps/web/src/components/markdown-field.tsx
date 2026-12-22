"use client";
import { Toolbar } from "@base-ui/react/toolbar";
import { Bold, CircleAlert, Heading, Italic, Link2, List, ListOrdered, type LucideIcon } from "lucide-react";
import { type KeyboardEvent, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { focusRing } from "@/lib/card";
import { hasFormatting } from "@/lib/markdown";
import {
  continueList,
  type Format,
  format,
  type LinkTarget,
  linkAt,
  setLink,
  type TextEdit,
} from "@/lib/markdown-edit";
import { cn } from "@/lib/utils";
import { FormattedText } from "./formatted-text";
import { LinkDialog } from "./link-dialog";

const TOOLS: { kind: Format | "link"; label: string; icon: LucideIcon; keys?: string }[] = [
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
  const shown = useDeferredValue(value);
  const formatted = useMemo(() => hasFormatting(shown), [shown]);
  const [link, setLinkTarget] = useState<LinkTarget | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  /** Erst nach dem Schließen einsetzen: solange hält der Dialog den Fokus. */
  const pending = useRef<TextEdit | null>(null);
  const remaining = maxLength - value.length;

  // Kein `maxLength` am Feld: das kürzt eingefügten Text still. Stattdessen sperrt es das Absenden.
  const tooLong = remaining < 0;
  useEffect(() => {
    field.current?.setCustomValidity(tooLong ? "Der Text ist zu lang. Bitte kürzen." : "");
  }, [tooLong]);

  function apply(next: TextEdit) {
    const area = field.current;
    if (!area) return;
    area.focus();
    replaceText(area, next.value, setValue);
    area.setSelectionRange(next.start, next.end);
  }

  const current = (area: HTMLTextAreaElement): TextEdit => ({
    value: area.value,
    start: area.selectionStart,
    end: area.selectionEnd,
  });

  function use(kind: Format | "link") {
    const area = field.current;
    if (!area) return;
    if (kind !== "link") return apply(format(kind, current(area)));
    setLinkTarget(linkAt(current(area)));
    setLinkOpen(true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.altKey) return;
    const area = event.currentTarget;
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey) {
      const tool = TOOLS.find((t) => t.keys === event.key.toLowerCase());
      if (!tool) return;
      event.preventDefault();
      use(tool.kind);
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
            onClick={() => use(kind)}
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
      <p id={`${id}-format`} className="text-base text-muted">
        Text markieren und einen Knopf wählen. Zeichen wie ** oder ## gehören zur Formatierung, später sieht
        man sie nicht.
      </p>
      <textarea
        ref={field}
        id={`${id}-field`}
        name={name}
        required={required}
        rows={8}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-invalid={tooLong || undefined}
        onKeyDown={onKeyDown}
        aria-describedby={hint ? `${id}-format ${id}-hint` : `${id}-format`}
        className="w-full rounded-xl border border-line-strong bg-surface px-4 py-3 text-lg aria-invalid:border-danger"
      />
      {hint && (
        <p id={`${id}-hint`} className="text-base text-muted">
          {hint}
        </p>
      )}
      <p
        role="status"
        className={cn(
          "flex items-start gap-2 text-base font-semibold",
          tooLong ? "text-danger" : "text-muted",
        )}
      >
        {tooLong && <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />}
        {tooLong
          ? `${-remaining} Zeichen zu viel. Bitte den Text kürzen.`
          : remaining <= SHOW_REMAINING && `Noch ${remaining} Zeichen`}
      </p>
      <LinkDialog
        open={linkOpen}
        target={link}
        finalFocus={field}
        onCancel={() => setLinkOpen(false)}
        onDone={(label, url) => {
          if (link) pending.current = setLink(value, link, label, url);
          setLinkOpen(false);
        }}
        onClosed={() => {
          if (pending.current) apply(pending.current);
          pending.current = null;
        }}
      />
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
