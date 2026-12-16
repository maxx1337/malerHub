"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

const DEBOUNCE_MS = 300;

/**
 * Hält die Seite aktuell: bei einer Änderung im Betrieb (Server-Sent Events, `/api/live`) und
 * beim Zurückkehren in die App werden die Serverdaten neu geladen. Eingaben in Formularen
 * bleiben dabei erhalten (`router.refresh`). Ohne Netz oder Anmeldung passiert nichts.
 */
export function LiveRefresh({ topics }: { topics: readonly string[] }) {
  const router = useRouter();
  const key = topics.join(",");

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      // Ohne Netz würde `router.refresh` die ganze Seite neu laden und Eingaben (z. B. Kamera) verwerfen.
      timer = setTimeout(() => {
        if (navigator.onLine) router.refresh();
      }, DEBOUNCE_MS);
    };
    const source = new EventSource(`/api/live?topics=${encodeURIComponent(key)}`);
    let opened = false;
    source.onmessage = refresh;
    // Nach einer Unterbrechung (Netz weg, Handy gesperrt) können Änderungen fehlen: einmal nachladen.
    source.onopen = () => {
      if (opened) refresh();
      opened = true;
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refresh);
    return () => {
      window.removeEventListener("online", refresh);
      clearTimeout(timer);
      source.close();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, key]);

  return null;
}
