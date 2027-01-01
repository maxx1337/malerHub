"use client";
import { useEffect } from "react";

/**
 * Kam der Link ohne Reiter (`?m=<id>` von Heute oder aus der Suche), den Reiter in der Adresse festhalten:
 * sonst spränge die Seite nach dem Knopf „In Arbeit“ in einen anderen Reiter.
 */
export function KeepStatus({ status }: { status: string }) {
  // Nur beim Öffnen: ein späterer Status gehört nicht zum gewählten Reiter.
  // biome-ignore lint/correctness/useExhaustiveDependencies: siehe oben
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("status") || !url.searchParams.has("m")) return;
    url.searchParams.set("status", status);
    window.history.replaceState(null, "", url);
  }, []);
  return null;
}
