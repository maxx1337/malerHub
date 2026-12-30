"use client";
import { useEffect, useRef } from "react";

/**
 * In der gewählten Zeile einer `ListDetail`-Liste: scrollt nur die Liste, nie die Seite, bis die Zeile zu
 * sehen ist (direkter Link auf einen Eintrag weiter unten).
 */
export function RevealRow() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const row = marker.current?.parentElement;
    const list = row?.closest<HTMLElement>("[data-list-scroll]");
    if (!row || !list) return;
    const [r, l] = [row.getBoundingClientRect(), list.getBoundingClientRect()];
    // Die Liste kann unten aus dem Fenster ragen: nur ihr sichtbarer Teil zählt.
    const bottom = Math.min(l.bottom, window.innerHeight);
    const room = list.scrollHeight - list.clientHeight - list.scrollTop;
    // Reicht das Scrollen der Liste nicht, lieber den Anfang stehen lassen statt halbe Zeilen zu zeigen.
    if (r.top >= l.top && (r.bottom <= bottom || r.bottom - room > bottom)) return;
    list.scrollTop += r.top - l.top - (bottom - l.top) / 3;
  }, []);
  return <span ref={marker} hidden />;
}
