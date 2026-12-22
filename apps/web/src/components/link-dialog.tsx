"use client";
import { CircleAlert } from "lucide-react";
import { type FormEvent, type RefObject, useId, useRef, useState } from "react";
import { typedHref } from "@/lib/markdown";
import type { LinkTarget } from "@/lib/markdown-edit";
import { DialogSheet } from "./dialog-sheet";
import { Button } from "./ui";

const field =
  "min-h-14 w-full rounded-xl border border-line-strong bg-surface px-4 text-lg aria-invalid:border-danger";

/** Fragt Text und Adresse eines Links ab. `onDone` mit `null` als Adresse entfernt den Link. */
export function LinkDialog({
  open,
  target,
  finalFocus,
  onDone,
  onCancel,
  onClosed,
}: {
  open: boolean;
  target: LinkTarget | null;
  finalFocus: RefObject<HTMLElement | null>;
  onDone: (label: string, url: string | null) => void;
  onCancel: () => void;
  onClosed: () => void;
}) {
  return (
    <DialogSheet
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      onClosed={onClosed}
      finalFocus={finalFocus}
      title={target?.existing ? "Link ändern" : "Link einfügen"}
    >
      {/* Der Inhalt wird bei jedem Öffnen neu aufgebaut und beginnt mit den Werten von `target`. */}
      {target && <LinkForm target={target} onDone={onDone} onCancel={onCancel} />}
    </DialogSheet>
  );
}

function LinkForm({
  target,
  onDone,
  onCancel,
}: {
  target: LinkTarget;
  onDone: (label: string, url: string | null) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const address = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(target.url);
  const [label, setLabel] = useState(target.label);
  const [invalid, setInvalid] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    // React reicht das Ereignis sonst an das Formular der Seite weiter (Portal).
    event.stopPropagation();
    const href = typedHref(url);
    if (!href) {
      setInvalid(true);
      address.current?.focus();
      return;
    }
    onDone(label.trim() || url.trim(), href);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-url`} className="font-semibold">
          Adresse
        </label>
        <input
          ref={address}
          id={`${id}-url`}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setInvalid(false);
          }}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : `${id}-hint`}
          className={field}
        />
        {invalid ? (
          <p id={`${id}-error`} className="flex items-start gap-2 text-base font-semibold text-danger">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            Bitte eine vollständige Adresse eingeben, zum Beispiel www.beispiel.de.
          </p>
        ) : (
          <p id={`${id}-hint`} className="text-base text-muted">
            Internetseite oder E-Mail-Adresse
          </p>
        )}
      </div>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Angezeigter Text (freiwillig)</span>
        <input
          autoComplete="off"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          className={field}
        />
      </label>
      <div className="flex flex-col gap-3">
        <Button type="submit">{target.existing ? "Link speichern" : "Link einfügen"}</Button>
        {target.existing && (
          <Button variant="danger" onClick={() => onDone(target.label, null)}>
            Link entfernen
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel}>
          Abbrechen
        </Button>
      </div>
    </form>
  );
}
