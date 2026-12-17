"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BADGE_CHANGED, syncBadge } from "@/lib/badge";
import { bannerPendingCount, fetchOutboxOwner, outboxCounts, processOutbox } from "@/lib/outbox/outbox";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";
import { resyncPushSubscription } from "@/lib/push/sync";
import { dropOfflineSnapshotOfOthers } from "@/modules/reports/offline-store";
import { useAppUpdate } from "./app-update";

/** Wie oft liegengebliebene Uploads erneut versucht werden, solange die App offen ist. */
const RETRY_INTERVAL_MS = 30_000;

/**
 * Läuft auf jeder Seite: registriert den Service Worker (nur Produktions-Build), sendet die
 * Upload-Outbox, sobald Netz da ist, und zeigt einen schmalen Hinweis bei fehlender Verbindung
 * oder wartenden eigenen Fotos. Ist niemand angemeldet, bittet er darum, damit Wartendes gesendet wird.
 * Außerdem: Hinweis auf eine neue Version (`useAppUpdate`), Zähler am App-Symbol vom Server holen
 * (beim Start, Zurückkehren, Seitenwechsel) und das Push-Abo dieses Geräts mit dem Server abgleichen.
 * Die Outbox wird statisch geladen: Auch die Offline-Erfassungsseite (ADR 0026) muss ohne Netz und
 * nach einem neuen Build senden können; nachgeladene Teile lägen nicht sicher im Cache.
 */
export function PwaClient() {
  // Betreiber-Oberfläche (eigener Host): kein Service Worker, keine Outbox.
  return usePathname().startsWith("/betreiber") ? null : <AppPwaClient />;
}

function AppPwaClient() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  // Wartende Einträge, aber niemand angemeldet (z. B. Sitzung abgelaufen): Hinweis „Bitte anmelden“.
  const [signedOut, setSignedOut] = useState(false);
  const pathname = usePathname();
  // Nach Seitenwechsel (z. B. An- oder Abmelden) die angemeldete Person neu abfragen.
  const ownerStale = useRef(true);

  const update = useAppUpdate();

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(() => resyncPushSubscription())
        .catch(() => {});
    }
  }, []);

  // Zähler am App-Symbol: Server ist die einzige Quelle.
  useEffect(() => {
    const sync = () => {
      if (document.visibilityState === "visible") syncBadge().catch(() => {});
    };
    document.addEventListener("visibilitychange", sync);
    window.addEventListener(BADGE_CHANGED, sync);
    window.addEventListener("online", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener(BADGE_CHANGED, sync);
      window.removeEventListener("online", sync);
    };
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
        const waiting = (await outboxCounts()).pending;
        if (navigator.onLine && (waiting > 0 || ownerStale.current)) {
          const current = await fetchOutboxOwner();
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
                  lock ? processOutbox({ ownerId }) : undefined,
                )
              : processOutbox({ ownerId }));
          }
        }
        const shown = waiting > 0 ? await bannerPendingCount(owner) : 0;
        if (!stopped) {
          setPending(shown);
          setSignedOut(waiting > 0 && owner === null && navigator.onLine);
        }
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
    window.dispatchEvent(new Event(BADGE_CHANGED));
  }, [pathname]);

  // Wiederholen nur, solange eigene Fotos warten.
  useEffect(() => {
    if (pending === 0) return;
    const timer = setInterval(() => window.dispatchEvent(new Event(OUTBOX_CHANGED)), RETRY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [pending]);

  const updateBar = update.available && (
    <div
      role="status"
      className="sticky top-0 z-10 flex items-center justify-center gap-3 bg-accent-hover px-5 py-2 text-base text-on-accent"
    >
      Neue Version verfügbar.
      <button
        type="button"
        onClick={update.apply}
        className="min-h-11 rounded-lg px-3 font-semibold underline focus-visible:outline-3 focus-visible:outline-on-accent"
      >
        Jetzt laden
      </button>
    </div>
  );
  if (online && pending === 0 && !signedOut) return updateBar || null;
  return (
    <div
      role="status"
      className="sticky top-0 z-10 bg-warning-subtle px-5 py-2 text-center text-base text-fg"
    >
      {!online && "Keine Verbindung. "}
      {signedOut && (
        <>
          Bitte anmelden, damit wartende Fotos und Meldungen gesendet werden.{" "}
          {pathname !== "/anmelden" && (
            <a href="/anmelden" className="font-semibold underline">
              Anmelden
            </a>
          )}
        </>
      )}
      {pending > 0 &&
        `${pending === 1 ? "1 Foto wird" : `${pending} Fotos werden`} ${online ? "hochgeladen …" : "später hochgeladen."}`}
    </div>
  );
}
