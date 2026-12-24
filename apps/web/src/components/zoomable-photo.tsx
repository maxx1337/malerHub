"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * Originalfoto mit Zoom: Schaltfläche „Vergrößern“ zeigt das Bild in dreifacher Breite, das
 * Verschieben geht durch Wischen. Zusätzlich funktioniert Zwei-Finger-Zoom des Browsers.
 * `subject` benennt das Foto im Knopf („Rückseite vergrößern“), wenn mehrere nebeneinander stehen.
 */
export function ZoomablePhoto({
  src,
  alt,
  subject,
  fit = false,
  onError,
}: {
  src: string;
  alt: string;
  subject?: string;
  /** Im Dialog: unvergrößert ganz sichtbar, auch im Hochformat. */
  fit?: boolean;
  onError?: () => void;
}) {
  const [zoomed, setZoomed] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          "overflow-auto rounded-xl border-2 border-line",
          fit ? "max-h-[50svh]" : "max-h-[70dvh]",
        )}
      >
        {/* biome-ignore lint/performance/noImgElement: kurzlebige signierte URL, darf nicht optimiert/gecacht werden */}
        <img
          src={src}
          alt={alt}
          onError={onError}
          className={cn(
            "h-auto",
            zoomed
              ? "w-[300%] max-w-none"
              : fit
                ? "mx-auto max-h-[calc(50svh-4px)] w-auto max-w-full"
                : "w-full",
          )}
        />
      </div>
      <Button variant="secondary" onClick={() => setZoomed((z) => !z)} aria-pressed={zoomed}>
        {subject
          ? `${subject} ${zoomed ? "verkleinern" : "vergrößern"}`
          : zoomed
            ? "Verkleinern"
            : "Vergrößern"}
      </Button>
    </div>
  );
}
