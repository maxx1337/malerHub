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
    if (r.top < l.top || r.bottom > Math.min(l.bottom, window.innerHeight)) {
      list.scrollTop += r.top - l.top - l.height / 3;
    }
  }, []);
  return <span ref={marker} hidden />;
}
