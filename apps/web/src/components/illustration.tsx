"use client";
import Image, { type ImageLoaderProps } from "next/image";
import { cn } from "@/lib/utils";

/**
 * Markenillustrationen (docs/design.md, Abschnitt „Bilder“). Die WebP-Dateien liegen fertig in
 * `public/illustrations/` (`pnpm --filter @malerhub/web assets:illustrations`), daher ein eigener
 * Loader statt des Bild-Optimierers: er wählt nur die passende vorbereitete Breite.
 */
const ILLUSTRATIONS = {
  "empty-first-use": { widths: [800, 1600], width: 800, height: 600 },
  "onboarding-install": { widths: [600, 1200], width: 600, height: 750 },
} as const;

export type IllustrationName = keyof typeof ILLUSTRATIONS;

/** Rein dekorativ: immer `alt=""`, feste Breite/Höhe gegen Layoutsprung. Größe über `className`. */
export function Illustration({ name, className }: { name: IllustrationName; className?: string }) {
  const { widths, width, height } = ILLUSTRATIONS[name];
  // Die Abfrage `w` wird vom Dateiserver ignoriert, trennt aber die Breiten für den Browser-Cache.
  const loader = ({ width: wanted }: ImageLoaderProps) => {
    const file = widths.find((w) => w >= wanted) ?? widths[widths.length - 1];
    return `/illustrations/${name}-${file}.webp?w=${file}`;
  };
  return (
    <Image
      loader={loader}
      src={name}
      alt=""
      width={width}
      height={height}
      sizes={`${width}px`}
      className={cn("select-none", className)}
      draggable={false}
    />
  );
}
