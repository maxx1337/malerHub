"use client";
import { useState, useTransition } from "react";
import { Notice } from "@/components/ui";
import type { PushTopicOption } from "@/modules/push-mutes";
import { setPushTopicAction } from "./actions";

/** Schalter je Thema. Speichert sofort, gilt für alle Geräte der Person. */
export function PushTopics({ options, muted }: { options: PushTopicOption[]; muted: string[] }) {
  const [off, setOff] = useState(() => new Set(muted));
  const [failed, setFailed] = useState(false);
  const [, startTransition] = useTransition();

  function toggle(topic: string, enabled: boolean) {
    const next = new Set(off);
    if (enabled) next.delete(topic);
    else next.add(topic);
    setOff(next);
    setFailed(false);
    startTransition(async () => {
      const result = await setPushTopicAction(topic, enabled).catch(() => ({ ok: false }));
      if (!result.ok) {
        setOff(off);
        setFailed(true);
      }
    });
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Benachrichtigungen</legend>
      {options.map((o) => (
        <label
          key={o.topic}
          className="flex min-h-16 cursor-pointer items-center gap-4 rounded-xl border-2 border-line px-4 py-3 hover:bg-surface-2 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-lg font-semibold">{o.label}</span>
            <span className="text-base text-muted">{o.hint}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-checked={!off.has(o.topic)}
            checked={!off.has(o.topic)}
            onChange={(e) => toggle(o.topic, e.currentTarget.checked)}
            className="size-7 shrink-0 accent-accent"
          />
        </label>
      ))}
      {failed && <Notice tone="error">Nicht gespeichert. Bitte noch einmal versuchen.</Notice>}
    </fieldset>
  );
}
