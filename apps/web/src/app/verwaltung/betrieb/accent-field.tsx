import { Plus, RotateCcw } from "lucide-react";
import { type CSSProperties, useId } from "react";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui";
import {
  type AccentPalette,
  accentPalette,
  type ColorMode,
  DEFAULT_ACCENT,
  DEFAULT_ACCENTS,
} from "@/lib/brand-accent";
import { parseHexColor } from "@/lib/branding-form";
import { focusRing } from "@/lib/card";
import { cn } from "@/lib/utils";
import { TextField } from "./text-field";

/** Farbwahl, Hex-Feld und Vorschau für beide Darstellungen. Leer: MalerHub-Standard. */
export function AccentField({
  value,
  error,
  onChange,
}: {
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const parsed = parseHexColor(value);
  // Während einer unfertigen Eingabe zeigt die Vorschau den Standard.
  const own = parsed && parsed !== DEFAULT_ACCENT ? parsed : null;
  return (
    <>
      <p className="text-base text-muted">
        Für Knöpfe, Links und die aktive Auswahl. MalerHub passt den Farbton so an, dass er hell und dunkel
        gut lesbar ist. Farben für den Status, zum Beispiel „Aktiv“, bleiben immer gleich.
      </p>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="font-semibold">
            Farbe wählen
          </label>
          <input
            id={id}
            type="color"
            value={parsed ?? DEFAULT_ACCENT}
            onChange={(e) => onChange(e.currentTarget.value)}
            className={cn(
              "h-14 w-28 cursor-pointer rounded-xl border border-line-strong bg-surface p-2",
              focusRing,
            )}
          />
        </div>
        <div className="min-w-40 flex-1 basis-40 md:max-w-60">
          <TextField
            label="Farbwert"
            name="accentColor"
            maxLength={7}
            placeholder={DEFAULT_ACCENT}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={value}
            error={error}
            onChange={(e) => onChange(e.currentTarget.value)}
          />
        </div>
        <Button
          variant="secondary"
          className="w-full sm:mt-7 sm:w-auto"
          disabled={value === ""}
          onClick={() => onChange("")}
        >
          <RotateCcw aria-hidden="true" className="size-6" />
          Standardfarbe
        </Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <AccentPreview mode="light" title="Hell" color={own} />
        <AccentPreview mode="dark" title="Dunkel" color={own} />
      </div>
    </>
  );
}

const variables = (p: AccentPalette) =>
  ({
    "--accent": p.accent,
    "--accent-hover": p.hover,
    "--on-accent": p.on,
    "--accent-subtle": p.subtle,
  }) as CSSProperties;

/** Beispiel in einer festen Darstellung. Nur zum Ansehen, deshalb ohne echte Knöpfe und Links. */
function AccentPreview({ mode, title, color }: { mode: ColorMode; title: string; color: string | null }) {
  const palette = color ? accentPalette(color, mode) : null;
  const shown = palette?.accent ?? DEFAULT_ACCENTS[mode];
  return (
    <figure
      className={cn(
        mode === "light" ? "theme-light" : "theme-dark",
        "flex flex-col gap-3 rounded-xl border border-line bg-bg p-4 text-fg",
      )}
      style={palette ? variables(palette) : undefined}
    >
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 text-base">
        <span className="font-semibold">{title}</span>
        <span className="text-muted">
          Farbton <span data-testid={`accent-${mode}`}>{shown}</span>
        </span>
      </figcaption>
      <div aria-hidden="true" className="flex flex-col items-start gap-3 rounded-lg bg-surface p-3">
        <span className="rounded-lg bg-accent-subtle px-3 py-2 text-base font-bold text-accent">Auswahl</span>
        <StatusChip tone="ok">Aktiv</StatusChip>
        <span className="flex min-h-12 items-center gap-2 rounded-xl bg-accent px-4 text-base font-semibold text-on-accent">
          <Plus className="size-5" />
          Meldung erfassen
        </span>
        <span className="text-base font-semibold text-accent underline underline-offset-4">
          Zur Baustelle
        </span>
      </div>
    </figure>
  );
}
