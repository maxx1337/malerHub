import type { PushTopic } from "@malerhub/db";
import { errorName } from "@/lib/error-name";
import type { PushMessage } from "@/lib/push/subscription";
import type { JobsDatabase } from "@/server/db";
import type { PushSender } from "@/server/push-delivery";
import { activePeople, pushToSubscriptions, type Recipient, subscriptionsFor } from "./job-push";
import { withoutMuted } from "./push-mutes";
import { holdQuiet } from "./quiet-hours";

/**
 * Nur Ereignisse der letzten 24 Stunden lösen einen Hinweis aus: Was vor einem Update oder einem langen
 * Ausfall liegt, wird nicht nachträglich gemeldet (es steht weiter unter „Heute“).
 */
export const NOTIFY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Hinweise an „das Büro“ gehen an Admin und Büro (ADR 0031). */
export const OFFICE = { roles: ["admin", "office"] } as const;

/**
 * Hinweis aus einem Job an Personen des Betriebs: nur aktive, ohne abgeschaltetes Thema, nach der Ruhezeit
 * (ADR 0029). `messageFor` gibt `null` zurück, wenn es für diese Person nichts zu melden gibt. Ohne `topic`
 * ist der Hinweis Pflicht. Vorher in der Datenbank vermerken, hier wird nur gesendet. Zahl der Pushes zurück.
 * Wirft nie: Vermerkt ist schon, eine Wiederholung sendet nichts, und spätere Schritte (z. B. Mail) sollen laufen.
 */
export async function notifyPeople(
  deps: { jobs: JobsDatabase; push: PushSender | null },
  tenantId: string,
  only: Parameters<typeof activePeople>[1],
  opts: { topic?: PushTopic; now: Date; messageFor: (person: Recipient) => PushMessage | null },
): Promise<number> {
  if (!deps.push) return 0;
  try {
    const { subs, messages } = await deps.jobs.withTenant(tenantId, async (tx) => {
      const messages = new Map<string, PushMessage>();
      const candidates = (await activePeople(tx, only)).filter((person) => {
        const message = opts.messageFor(person);
        if (message) messages.set(person.id, message);
        return message !== null;
      });
      const wanted = opts.topic ? await withoutMuted(tx, candidates, opts.topic) : candidates;
      const people = await holdQuiet(tx, tenantId, wanted, opts.now);
      return {
        messages,
        subs: await subscriptionsFor(
          tx,
          people.map((p) => p.id),
        ),
      };
    });
    // Abos gibt es nur zu Personen mit Nachricht.
    return await pushToSubscriptions(
      deps.push,
      deps.jobs,
      tenantId,
      subs,
      (userId) => messages.get(userId) as PushMessage,
    );
  } catch (error) {
    // Nur ID des Betriebs und Fehlerart, keine Inhalte.
    console.warn(
      `Hinweis (${opts.topic ?? "Pflicht"}): Push für Betrieb ${tenantId} fehlgeschlagen (${errorName(error)})`,
    );
    return 0;
  }
}
