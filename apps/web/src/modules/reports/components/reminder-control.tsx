"use client";
import { AlarmClock } from "lucide-react";
import { useState, useTransition } from "react";
import { clearReminderAction, setReminderAction } from "@/app/meldungen/actions";
import { ActionMenu } from "@/components/action-menu";
import { Button, Notice } from "@/components/ui";
import { REMINDER_LABEL, REMINDER_PRESETS } from "../reminders";

/**
 * „Erinnere mich in …“: Knopf mit den Zeitspannen (Bottom-Sheet am Handy, Menü am Desktop). Ist eine
 * Erinnerung gesetzt, steht der Zeitpunkt als Text da, mit „Entfernen“. `current` ist vom Server
 * fertig formatiert (z. B. „morgen, 07:00“).
 */
export function ReminderControl({ reportId, current }: { reportId: string; current: string | null }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (action: () => ReturnType<typeof setReminderAction>) =>
    startTransition(async () => {
      const result = await action();
      setError(result.ok ? null : result.message);
    });

  return (
    <div className="flex flex-col gap-2" aria-busy={pending}>
      {current && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base">
          <span className="font-semibold">Erinnerung: {current}</span>
          <Button
            variant="secondary"
            className="min-h-12 w-auto text-base"
            busy={pending}
            onClick={() => run(() => clearReminderAction(reportId))}
          >
            Entfernen
          </Button>
        </p>
      )}
      <div>
        <ActionMenu
          label={current ? "Erinnerung ändern" : "Erinnern"}
          title="Erinnere mich in …"
          icon={AlarmClock}
          items={REMINDER_PRESETS.map((preset) => ({
            label: REMINDER_LABEL[preset],
            disabled: pending,
            onSelect: () => run(() => setReminderAction(reportId, preset)),
          }))}
        />
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
