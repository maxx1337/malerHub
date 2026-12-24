"use client";
import { Check, Image as ImageIcon, ImageUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { ICON_MIN_SIDE, IMAGE_TYPES } from "@/lib/brand";
import {
  checkIconSize,
  checkImageFile,
  FULL_CROP,
  IMAGE_PROBLEM_TEXT,
  type ImageProblem,
  maxZoom,
} from "@/lib/branding-form";
import { ColorField } from "./color-field";
import { CroppedImage, type PickedIcon, type PickedImage } from "./icon-image";

type Step =
  | { name: "pick"; problem?: ImageProblem }
  | { name: "loading"; fileName: string; percent: number }
  | { name: "crop"; image: PickedIcon };

export type DialogKind = "icon" | "logo";

/** Liest die Datei mit Fortschritt und prüft, ob der Browser sie als Bild lesen kann. */
function readImage(file: File, onProgress: (percent: number) => void) {
  const reader = new FileReader();
  const result = new Promise<PickedImage>((resolve, reject) => {
    reader.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => resolve({ file, url, width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("format"));
      };
      image.src = url;
    };
    reader.readAsArrayBuffer(file);
  });
  return { result, abort: () => reader.abort() };
}

/**
 * Bild wählen; beim Symbol folgt der Ausschnitt. Das Ergebnis wird nur vorgemerkt und erst mit dem
 * Formular gesendet. Die Eltern geben mit `key` je Öffnen einen neuen Zustand.
 */
export function ImageDialog({
  kind,
  open,
  onClose,
  background,
  onPickIcon,
  onPickLogo,
}: {
  kind: DialogKind;
  open: boolean;
  onClose: () => void;
  background: string;
  onPickIcon: (image: PickedIcon, background: string) => void;
  onPickLogo: (image: PickedImage) => void;
}) {
  const [step, setStep] = useState<Step>({ name: "pick" });
  const [color, setColor] = useState(background);
  const input = useRef<HTMLInputElement>(null);
  /** Laufendes Lesen; wird bei Abbruch verworfen. */
  const running = useRef<{ abort: () => void } | null>(null);
  /** Noch nicht übernommene Vorschau-Adresse, sonst bleibt die Datei im Speicher. */
  const unused = useRef<string | null>(null);

  const discard = () => {
    running.current?.abort();
    running.current = null;
    if (unused.current) URL.revokeObjectURL(unused.current);
    unused.current = null;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: nur beim Verlassen aufräumen
  useEffect(() => discard, []);

  const close = () => {
    discard();
    onClose();
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    discard();
    const problem = checkImageFile(file);
    if (problem) return setStep({ name: "pick", problem });
    setStep({ name: "loading", fileName: file.name, percent: 0 });
    const read = readImage(file, (percent) => {
      if (running.current === read) setStep({ name: "loading", fileName: file.name, percent });
    });
    running.current = read;
    try {
      const image = await read.result;
      if (running.current !== read) return URL.revokeObjectURL(image.url);
      running.current = null;
      if (kind === "logo") {
        onPickLogo(image);
        return onClose();
      }
      const small = checkIconSize(image.width, image.height);
      if (small) {
        URL.revokeObjectURL(image.url);
        return setStep({ name: "pick", problem: small });
      }
      unused.current = image.url;
      setStep({ name: "crop", image: { ...image, crop: FULL_CROP } });
    } catch {
      if (running.current === read) setStep({ name: "pick", problem: "format" });
    }
  };

  const title =
    step.name === "crop"
      ? "Ausschnitt wählen"
      : kind === "icon"
        ? "Symbol hochladen"
        : "Breites Logo hochladen";

  return (
    <DialogSheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title={title}
      description={
        step.name === "crop" ? "Der Kreis zeigt, was bei einem runden Symbol sichtbar bleibt." : undefined
      }
    >
      {step.name === "pick" && (
        <>
          {step.problem && <Notice tone="error">{IMAGE_PROBLEM_TEXT[step.problem]}</Notice>}
          {/* Ablegen per Maus ist nur Zugabe; der Knopf darin ist der zugängliche Weg. */}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: siehe oben */}
          <div
            className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-line-strong px-4 py-8 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void choose(e.dataTransfer.files[0]);
            }}
          >
            <ImageUp aria-hidden="true" className="size-10 text-accent" />
            <p className="text-lg font-semibold">
              {kind === "icon" ? "Quadratisches Symbol auswählen" : "Breites Logo auswählen"}
            </p>
            <p className="text-base text-muted">
              {kind === "icon" && (
                <>
                  Mindestens {ICON_MIN_SIDE} × {ICON_MIN_SIDE} Pixel
                  <br />
                </>
              )}
              PNG, JPEG oder WebP bis 5 MB
            </p>
            <Button className="w-auto" onClick={() => input.current?.click()}>
              Datei auswählen
            </Button>
          </div>
          <input
            ref={input}
            type="file"
            accept={IMAGE_TYPES.join(",")}
            className="hidden"
            data-testid={`${kind}-file`}
            onChange={(e) => {
              void choose(e.currentTarget.files?.[0]);
              // Dieselbe Datei soll nach einem Fehler erneut wählbar sein.
              e.currentTarget.value = "";
            }}
          />
          <Button variant="secondary" onClick={close}>
            Abbrechen
          </Button>
        </>
      )}

      {step.name === "loading" && (
        <>
          <p className="flex items-center gap-2 text-lg">
            <ImageIcon aria-hidden="true" className="size-6 shrink-0" />
            <span className="min-w-0 break-all">{step.fileName}</span>
          </p>
          <progress className="h-2 w-full accent-accent" max={100} value={step.percent}>
            {step.percent} %
          </progress>
          <p role="status" className="text-lg">
            Bild wird geladen … {step.percent} %
          </p>
          <Button variant="secondary" onClick={close}>
            Abbrechen
          </Button>
        </>
      )}

      {step.name === "crop" && (
        <CropStep
          image={step.image}
          color={color}
          onColor={setColor}
          onChange={(image) => setStep({ name: "crop", image })}
          onApply={() => {
            unused.current = null;
            onPickIcon(step.image, color);
            onClose();
          }}
          onCancel={close}
        />
      )}
    </DialogSheet>
  );
}

function CropStep({
  image,
  color,
  onColor,
  onChange,
  onApply,
  onCancel,
}: {
  image: PickedIcon;
  color: string;
  onColor: (color: string) => void;
  onChange: (image: PickedIcon) => void;
  onApply: () => void;
  onCancel: () => void;
}) {
  const slider = (label: string, key: "zoom" | "x" | "y", min: number, max: number) => (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="font-semibold">{label}</span>
      <input
        type="range"
        className="h-12 w-full accent-accent"
        min={min}
        max={max}
        step={0.01}
        value={image.crop[key]}
        aria-valuetext={`${Math.round(image.crop[key] * 100)} %`}
        onChange={(e) =>
          onChange({ ...image, crop: { ...image.crop, [key]: Number(e.currentTarget.value) } })
        }
      />
    </label>
  );
  return (
    <>
      <div className="flex justify-center rounded-xl border border-line bg-surface-2 p-4">
        <div className="relative size-64 outline-2 outline-accent" style={{ backgroundColor: color }}>
          <CroppedImage image={image} />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-dashed border-line-strong"
          />
        </div>
      </div>
      {slider("Vergrößern", "zoom", 1, maxZoom(image.width, image.height))}
      <div className="grid gap-3 md:grid-cols-2">
        {slider("Horizontal", "x", 0, 1)}
        {slider("Vertikal", "y", 0, 1)}
      </div>
      <ColorField value={color} onChange={onColor} stacked />
      <Button onClick={onApply}>
        <Check aria-hidden="true" className="size-6" />
        Symbol übernehmen
      </Button>
      <Button variant="secondary" onClick={onCancel}>
        Abbrechen
      </Button>
    </>
  );
}
