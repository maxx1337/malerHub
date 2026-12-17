"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { swRegistration } from "@/lib/pwa";

/** Stand dieses Builds (next.config.ts, `env`), im Browser und auf dem Server gleich eingebaut. */
const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
/** Höchstens so oft beim Zurückkehren in die App nachfragen. */
const CHECK_EVERY_MS = 60_000;
/** Solange die App offen bleibt (Büro-Rechner), regelmäßig nachfragen. */
const POLL_MS = 15 * 60_000;

export type UpdateState = { available: false } | { available: true; apply: () => void };

/**
 * Neue Version erkennen, ohne Arbeit zu verlieren: (1) ein neuer Service Worker wartet, (2) der
 * Server läuft mit einem neueren Build (`/api/version`). Dann zeigt die App einen Hinweis.
 * Neu geladen wird nur auf Tipp oder beim nächsten Seitenwechsel (dann ist die alte Seite ohnehin
 * verlassen). Ein wartender Service Worker wird vorher aktiviert (`SKIP_WAITING`).
 */
export function useAppUpdate(): UpdateState {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [newBuild, setNewBuild] = useState(false);
  const pathname = usePathname();
  const lastPath = useRef(pathname);

  useEffect(() => {
    let stopped = false;
    let lastCheck = 0;
    let reg: ServiceWorkerRegistration | undefined;
    const track = (r: ServiceWorkerRegistration) => {
      // Nur ein Update, wenn schon eine Version die Seite steuert (nicht bei der ersten Installation).
      if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting);
      r.addEventListener("updatefound", () => {
        const next = r.installing;
        next?.addEventListener("statechange", () => {
          if (!stopped && next.state === "installed" && navigator.serviceWorker.controller) setWaiting(next);
        });
      });
    };
    swRegistration()
      .then((r) => {
        if (!r || stopped) return;
        reg = r;
        track(r);
      })
      .catch(() => {});

    const check = async () => {
      if (Date.now() - lastCheck < CHECK_EVERY_MS || !navigator.onLine) return;
      lastCheck = Date.now();
      reg?.update().catch(() => {});
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        const { build } = (await res.json()) as { build?: unknown };
        if (!stopped && typeof build === "string" && build !== BUILD_ID) setNewBuild(true);
      } catch {
        // Offline oder Server startet gerade neu: später wieder.
      }
    };
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(check, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const available = waiting !== null || newBuild;
  const apply = () => {
    if (!waiting) {
      window.location.reload();
      return;
    }
    navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), {
      once: true,
    });
    waiting.postMessage({ type: "SKIP_WAITING" });
  };

  // Seitenwechsel mit wartender Version: neue Seite gleich vollständig neu laden.
  // biome-ignore lint/correctness/useExhaustiveDependencies: nur bei Seitenwechsel
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (available) apply();
  }, [pathname]);

  return available ? { available: true, apply } : { available: false };
}
