"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";
import { dropOfflineSnapshotOfOthers } from "@/modules/reports/offline-store";

/** Wie oft liegengebliebene Uploads erneut versucht werden, solange die App offen ist. */
const RETRY_INTERVAL_MS = 30_000;

/**
 * Läuft auf jeder Seite: registriert den Service Worker (nur Produktions-Build), sendet die
 * Upload-Outbox, sobald Netz da ist, und zeigt einen schmalen Hinweis bei fehlender Verbindung
 * oder wartenden eigenen Fotos. Die Outbox (Dexie) wird erst nachgeladen, damit sie keine Seite bremst.
 */
export function PwaClient() {
  // Betreiber-Oberfläche (eigener Host): kein Service Worker, keine Outbox.
  return usePathname().startsWith("/betreiber") ? null : <AppPwaClient />;
}

function AppPwaClient() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const pathname = usePathname();
  // Nach Seitenwechsel (z. B. An- oder Abmelden) die angemeldete Person neu abfragen.
  const ownerStale = useRef(true);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let running = false;
    let again = false;
    // Zuletzt bekannte angemeldete Person (bleibt ohne Netz gültig). Gesendet und gezählt werden
    // nur ihre Einträge; Einträge anderer Personen warten, bis diese wieder angemeldet ist.
    // `undefined`: noch keine erfolgreiche Abfrage, das Banner zählt dann alle wartenden Einträge.
    let owner: string | null | undefined;
    const sync = async (): Promise<void> => {
      if (running) {
        again = true; // z. B. Anmeldung während eines Durchlaufs: danach noch einmal.
        return;
      }
      running = true;
      again = false;
      try {
        const outbox = await import("@/lib/outbox/outbox");
        const waiting = (await outbox.outboxCounts()).pending;
        if (navigator.onLine && (waiting > 0 || ownerStale.current)) {
          const current = await outbox.fetchOutboxOwner();
          if (current !== undefined) {
            owner = current;
            ownerStale.current = false;
            // Andere Person angemeldet: Vorname und Baustellen der vorigen nicht mehr ohne Netz zeigen.
            if (current) await dropOfflineSnapshotOfOthers(current).catch(() => false);
          }
          const ownerId = owner;
          if (waiting > 0 && ownerId) {
            // Nur ein Tab sendet gleichzeitig: ohne Lock (`null`) übernimmt ein anderer Tab.
            await (navigator.locks
              ? navigator.locks.request("malerhub-outbox", { ifAvailable: true }, (lock) =>
                  lock ? outbox.processOutbox({ ownerId }) : undefined,
                )
              : outbox.processOutbox({ ownerId }));
          }
        }
        const shown = waiting > 0 ? await outbox.bannerPendingCount(owner) : 0;
        if (!stopped) setPending(shown);
      } finally {
        running = false;
      }
      if (again && !stopped) await sync();
    };
    const trigger = () => {
      setOnline(navigator.onLine);
      sync().catch(() => {});
    };
    const onVisible = () => document.visibilityState === "visible" && trigger();

    trigger();
    window.addEventListener("online", trigger);
    window.addEventListener("offline", trigger);
    window.addEventListener(OUTBOX_CHANGED, trigger);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.removeEventListener("online", trigger);
      window.removeEventListener("offline", trigger);
      window.removeEventListener(OUTBOX_CHANGED, trigger);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Seitenwechsel: Person neu abfragen und senden (nach der Anmeldung geht es sofort weiter).
  // biome-ignore lint/correctness/useExhaustiveDependencies: läuft bewusst bei jedem Seitenwechsel
  useEffect(() => {
    ownerStale.current = true;
    window.dispatchEvent(new Event(OUTBOX_CHANGED));
  }, [pathname]);

  // Wiederholen nur, solange eigene Fotos warten.
  useEffect(() => {
    if (pending === 0) return;
    const timer = setInterval(() => window.dispatchEvent(new Event(OUTBOX_CHANGED)), RETRY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [pending]);

  if (online && pending === 0) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-10 bg-amber-100 px-5 py-2 text-center text-base text-amber-950"
    >
      {!online && "Keine Verbindung. "}
      {pending > 0 &&
        `${pending === 1 ? "1 Foto wird" : `${pending} Fotos werden`} ${online ? "hochgeladen …" : "später hochgeladen."}`}
    </div>
  );
}
