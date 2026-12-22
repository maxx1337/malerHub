"use client";
import { useState } from "react";
import { ZoomablePhoto } from "@/components/zoomable-photo";
import { cn } from "@/lib/utils";
import { PHOTO_SIDES } from "../domain";

type Side = (typeof PHOTO_SIDES)[number];
const SIDE_LABEL: Record<Side, string> = { front: "Vorderseite", back: "Rückseite" };

/**
 * Fotos zur Prüfung. Handy: Umschalter „Vorderseite | Rückseite“, ein Foto groß. Ab 800 px
 * Containerbreite (Tablet quer, Rechner): beide Fotos nebeneinander zum Vergleichen, ohne Umschalter.
 * Jedes Foto lässt sich vergrößern. Jedes Bild steht nur einmal im DOM (signierte URL, ein Abruf).
 * Misst die Breite am umgebenden `ContainerQuery` der Seite (wie die Fahrerliste daneben).
 */
export function PhotoReview({ photos }: { photos: { side: Side; src: string }[] }) {
  const [shown, setShown] = useState<Side>("front");
  const bySide = new Map(photos.map((p) => [p.side, p.src]));
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="@min-[800px]:hidden">
        <legend className="sr-only">Seite zeigen</legend>
        <div className="grid grid-cols-2 gap-2">
          {PHOTO_SIDES.map((side) => (
            <button
              key={side}
              type="button"
              aria-pressed={shown === side}
              onClick={() => setShown(side)}
              className={cn(
                "flex min-h-12 items-center justify-center rounded-xl border-2 px-4 text-base font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent",
                shown === side
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line-strong hover:bg-surface-2",
              )}
            >
              {SIDE_LABEL[side]}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid items-start gap-4 @min-[800px]:grid-cols-2">
        {PHOTO_SIDES.map((side) => {
          const src = bySide.get(side);
          return (
            <figure
              key={side}
              className={cn("flex-col gap-2", shown === side ? "flex" : "hidden @min-[800px]:flex")}
            >
              <figcaption className="text-lg font-semibold">{SIDE_LABEL[side]}</figcaption>
              {src ? (
                <ZoomablePhoto
                  src={src}
                  alt={`Führerschein ${SIDE_LABEL[side]}`}
                  subject={SIDE_LABEL[side]}
                />
              ) : (
                <p className="rounded-xl border-2 border-dashed border-line p-6 text-muted">
                  Dieses Foto fehlt noch.
                </p>
              )}
            </figure>
          );
        })}
      </div>
    </div>
  );
}
