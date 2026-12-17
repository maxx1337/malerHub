"use client";
import { useState } from "react";
import { Button } from "@/components/ui";

/**
 * Originalfoto mit Zoom: Schaltfläche „Vergrößern“ zeigt das Bild in dreifacher Breite, das
 * Verschieben geht durch Wischen. Zusätzlich funktioniert Zwei-Finger-Zoom des Browsers.
 */
export function ZoomablePhoto({ src, alt }: { src: string; alt: string }) {
  const [zoomed, setZoomed] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="max-h-[70dvh] overflow-auto rounded-xl border-2 border-line">
        {/* biome-ignore lint/performance/noImgElement: kurzlebige signierte URL, darf nicht optimiert/gecacht werden */}
        <img src={src} alt={alt} className={zoomed ? "h-auto w-[300%] max-w-none" : "h-auto w-full"} />
      </div>
      <Button variant="secondary" onClick={() => setZoomed((z) => !z)} aria-pressed={zoomed}>
        {zoomed ? "Verkleinern" : "Vergrößern"}
      </Button>
    </div>
  );
}
