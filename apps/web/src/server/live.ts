import "server-only";
import { after } from "next/server";

/**
 * Live-Aktualisierung (Server-Sent Events): Wer etwas speichert, meldet nur "Thema im Betrieb
 * hat sich geändert". Die Ereignisse enthalten nie Daten oder Personen; die Seiten laden ihre
 * Daten danach selbst vom Server (mit Anmeldung und Rechteprüfung).
 * Der Verteiler liegt im Speicher des Next-Prozesses (die App läuft als eine Instanz, siehe
 * docs/operations.md). Bei mehreren Instanzen müsste er über Postgres LISTEN/NOTIFY laufen.
 */
export const LIVE_TOPICS = ["reports", "license-check", "announcements", "training"] as const;
export type LiveTopic = (typeof LIVE_TOPICS)[number];

export const isLiveTopic = (value: string): value is LiveTopic =>
  (LIVE_TOPICS as readonly string[]).includes(value);

type Listener = (topic: LiveTopic) => void;
export interface LiveBus {
  publish(tenantId: string, topic: LiveTopic): void;
  /** Gibt die Abmeldung zurück. */
  subscribe(tenantId: string, listener: Listener): () => void;
}

export function createLiveBus(): LiveBus {
  const listeners = new Map<string, Set<Listener>>();
  return {
    publish(tenantId, topic) {
      for (const listener of listeners.get(tenantId) ?? []) {
        try {
          listener(topic);
        } catch {
          // Ein kaputter Empfänger darf andere nicht stören.
        }
      }
    },
    subscribe(tenantId, listener) {
      let set = listeners.get(tenantId);
      if (!set) {
        set = new Set();
        listeners.set(tenantId, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        // Nur den eigenen (leeren) Eintrag entfernen, nie den einer späteren Anmeldung.
        if (set.size === 0 && listeners.get(tenantId) === set) listeners.delete(tenantId);
      };
    },
  };
}

const globalForLive = globalThis as unknown as { __malerhubLive?: LiveBus };
export const liveBus = (): LiveBus => (globalForLive.__malerhubLive ??= createLiveBus());

/** Nach dem Speichern aufrufen: alle offenen Seiten des Betriebs laden neu. */
export const publishChange = (tenantId: string, topic: LiveTopic) => liveBus().publish(tenantId, topic);

/**
 * Wie `publishChange`, aber erst nach dem Senden der Antwort. Sonst lädt die Seite des Absenders
 * mitten in der laufenden Server Action neu und verliert deren Ergebnis (Formular wird zurückgesetzt).
 */
export const publishAfterResponse = (tenantId: string, topic: LiveTopic) =>
  after(() => publishChange(tenantId, topic));
