"use client";
import { useEffect } from "react";
import { applyBadge } from "@/lib/badge";
import { swRegistration } from "@/lib/pwa";
import type { Inbox } from "@/server/badge";
import { markInboxSeenAction } from "@/server/badge-actions";

/**
 * Auf Seiten mit einem Eingang (z. B. alle Meldungen): beim Anzeigen als angesehen merken,
 * Zähler am App-Symbol aktualisieren und passende Benachrichtigungen schließen. Erst im Browser
 * (nicht beim Rendern auf dem Server), damit ein Vorladen der Seite nichts als gelesen markiert.
 */
export function InboxSeen({
  inbox,
  path,
  shown,
}: {
  inbox: Inbox;
  path: string;
  /** Kennung des angezeigten Stands. Ändert sie sich bei offener Seite (Live-Update), gilt auch das als angesehen. */
  shown: string;
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` löst nur das erneute Vermerken aus.
  useEffect(() => {
    let stopped = false;
    const mark = () => {
      if (document.visibilityState !== "visible") return;
      markInboxSeenAction(inbox)
        .then((count) => (stopped ? undefined : applyBadge(count)))
        .catch(() => {});
      swRegistration()
        .then((reg) => reg?.getNotifications())
        .then((list) => {
          for (const n of list ?? []) if ((n.data as { url?: unknown } | null)?.url === path) n.close();
        })
        .catch(() => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", mark);
    };
  }, [inbox, path, shown]);
  return null;
}
