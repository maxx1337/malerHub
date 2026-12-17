import type { OutboxEntry } from "./outbox";

/**
 * Zustand eines Eintrags aus Sicht der Person (Anzeige in Listen). Reine Zuordnung, die Outbox
 * selbst (Format, Wiederholung) bleibt unverändert.
 * - `sending`: liegt auf dem Handy und wird gesendet, sobald Netz da ist und die App offen ist.
 * - `failed`: wird nicht mehr automatisch gesendet.
 */
export type SyncState = "sending" | "failed";

export const syncStateOf = (entry: Pick<OutboxEntry, "status">): SyncState =>
  entry.status === "failed" ? "failed" : "sending";

export const SYNC_LABEL: Record<SyncState, string> = {
  sending: "Auf dem Handy, wird gesendet",
  failed: "Nicht gesendet",
};

/** Nächster Schritt für die Person. */
export const SYNC_NEXT_STEP: Record<SyncState, string> = {
  sending: "Das passiert automatisch, sobald Netz da ist und die App offen ist.",
  failed: "Bitte im Büro melden und die Meldung unter „Dieses Handy“ löschen.",
};
