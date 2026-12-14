"use client";
import { useEffect, useState } from "react";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";

/** Wie oft liegengebliebene Uploads erneut versucht werden, solange die App offen ist. */
const RETRY_INTERVAL_MS = 30_000;

/**
 * Läuft auf jeder Seite: registriert den Service Worker (nur Produktions-Build), sendet die
 * Upload-Outbox, sobald Netz da ist, und zeigt einen schmalen Hinweis bei fehlender Verbindung
 * oder wartenden Fotos. Die Outbox (Dexie) wird erst nachgeladen, damit sie keine Seite bremst.
 */
export function PwaClient() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    const sync = async () => {
      const outbox = await import("@/lib/outbox/outbox");
      if (navigator.onLine) {
        // Nur ein Tab sendet gleichzeitig (Web Locks, falls vorhanden).
        const run = () => outbox.processOutbox();
        await (navigator.locks
          ? navigator.locks.request("malerhub-outbox", { ifAvailable: true }, run)
          : run());
      }
      if (!stopped) setPending((await outbox.outboxCounts()).pending);
    };
    const trigger = () => {
      setOnline(navigator.onLine);
      sync().catch(() => {});
    };
    const onVisible = () => document.visibilityState === "visible" && trigger();

    trigger();
    const timer = setInterval(trigger, RETRY_INTERVAL_MS);
    window.addEventListener("online", trigger);
    window.addEventListener("offline", trigger);
    window.addEventListener(OUTBOX_CHANGED, trigger);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("online", trigger);
      window.removeEventListener("offline", trigger);
      window.removeEventListener(OUTBOX_CHANGED, trigger);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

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
