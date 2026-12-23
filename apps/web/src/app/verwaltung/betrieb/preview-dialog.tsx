"use client";
import { ArrowLeft, X } from "lucide-react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button } from "@/components/ui";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";
import { CroppedImage, type PickedIcon } from "./icon-image";

/** Womit das Symbol nach dem Speichern erscheint. */
export type IconPreview =
  | { kind: "picked"; image: PickedIcon }
  | { kind: "saved"; src: string }
  | { kind: "default" }
  | { kind: "initials" };

/** Symbol in beliebiger Größe und Form; `className` gibt beides vor. */
export function IconTile({
  icon,
  name,
  background,
  className,
}: {
  icon: IconPreview;
  name: string;
  background: string;
  className: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("block shrink-0 overflow-hidden shadow-card", className)}
      style={icon.kind === "picked" ? { backgroundColor: background } : undefined}
    >
      {icon.kind === "picked" && <CroppedImage image={icon.image} />}
      {(icon.kind === "saved" || icon.kind === "default") && (
        // biome-ignore lint/performance/noImgElement: fertig skaliertes Symbol
        <img src={icon.kind === "saved" ? icon.src : "/icons/icon-512.png"} alt="" className="size-full" />
      )}
      {icon.kind === "initials" && (
        <span className="flex size-full items-center justify-center bg-accent font-bold text-on-accent">
          {initials(name)}
        </span>
      )}
    </span>
  );
}

const SHAPES = [
  { label: "Android Rund", shape: "rounded-full" },
  { label: "Android Abgerundet", shape: "rounded-2xl" },
  { label: "iPhone", shape: "rounded-[22%]" },
];

export function PreviewDialog({
  open,
  onClose,
  icon,
  background,
  displayName,
  shortName,
  colorPending,
}: {
  open: boolean;
  onClose: () => void;
  icon: IconPreview;
  background: string;
  displayName: string;
  shortName: string;
  /** Neue Farbe bei gespeichertem Symbol: das Bild entsteht erst auf dem Server neu. */
  colorPending: boolean;
}) {
  return (
    <DialogSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Vorschau App-Symbol"
      description="So erscheint Ihr Betrieb auf dem Startbildschirm."
    >
      {colorPending && (
        <p className="text-base text-muted">Die neue Hintergrundfarbe sehen Sie nach dem Speichern.</p>
      )}
      <ul className="grid grid-cols-3 gap-2 text-center">
        {SHAPES.map(({ label, shape }) => (
          <li key={label} className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-col items-center gap-3 rounded-xl border border-line bg-bg px-1 py-5">
              <IconTile
                icon={icon}
                name={displayName}
                background={background}
                className={cn("size-16 text-xl", shape)}
              />
              <span className="w-full truncate text-sm">{shortName}</span>
            </div>
            <span className="text-sm text-muted">{label}</span>
          </li>
        ))}
      </ul>
      <h3 className="border-t border-line pt-4 text-xl font-bold">Browser-Tab</h3>
      <div className="rounded-xl bg-surface-2 px-3 pt-3">
        <div className="flex w-fit max-w-full items-center gap-2 rounded-t-lg bg-surface px-3 py-2">
          <IconTile
            icon={icon}
            name={displayName}
            background={background}
            className="size-5 rounded-sm text-[0.5rem]"
          />
          <span className="truncate text-base">{displayName}</span>
          <X aria-hidden="true" className="size-5 shrink-0" />
        </div>
      </div>
      <Button onClick={onClose}>
        <ArrowLeft aria-hidden="true" className="size-6" />
        Zurück zum Betrieb
      </Button>
    </DialogSheet>
  );
}
