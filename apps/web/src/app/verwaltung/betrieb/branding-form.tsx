"use client";
import { RotateCcw, Save, Smartphone, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { DISPLAY_NAME_MAX, SHORT_NAME_MAX } from "@/lib/brand";
import {
  type BrandingValues,
  brandingFormData,
  FIELD_ERROR_TEXT,
  type FieldErrors,
  IMAGE_PROBLEM_TEXT,
  type ImageChange,
  type ImageProblem,
  initialValues,
  requiredErrors,
  type SavedBranding,
  savedAccent,
} from "@/lib/branding-form";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { AccentField } from "./accent-field";
import { ColorField } from "./color-field";
import type { PickedIcon, PickedImage } from "./icon-image";
import { type DialogKind, ImageDialog } from "./image-dialog";
import { type IconPreview, IconTile, PreviewDialog } from "./preview-dialog";
import { TextField } from "./text-field";

type Result = { ok: true } | { ok: false; message: string } | null;

const quiet = "w-auto border-transparent bg-transparent px-2";

function failure(status: number): string {
  if (status === 401) return "Ihre Anmeldung ist abgelaufen. Bitte melden Sie sich neu an.";
  if (status === 403) return "Dafür haben Sie keine Berechtigung.";
  if (status === 413) return IMAGE_PROBLEM_TEXT.too_large;
  return "Das Speichern hat nicht geklappt. Ihre Eingaben sind noch da. Bitte versuchen Sie es erneut.";
}

/**
 * Erscheinungsbild des Betriebs. Symbol, Logo und Zurücksetzen werden nur vorgemerkt und erst mit
 * „Änderungen speichern“ gesendet.
 */
export function BrandingForm({
  tenantName,
  saved,
  savedIcon,
  savedLogo,
}: {
  tenantName: string;
  saved: SavedBranding | null;
  savedIcon: string | null;
  savedLogo: string | null;
}) {
  const router = useRouter();
  const baseline = initialValues(saved, tenantName);
  const [values, setValues] = useState(baseline);
  const [icon, setIcon] = useState<ImageChange<PickedIcon>>(null);
  const [logo, setLogo] = useState<ImageChange<PickedImage>>(null);
  const [reset, setReset] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [result, setResult] = useState<Result>(null);
  const [dialog, setDialog] = useState<{ kind: DialogKind | "preview" | "reset"; open: boolean; n: number }>({
    kind: "icon",
    open: false,
    n: 0,
  });
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = sending || refreshing;
  const status = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);

  const dirty =
    reset ||
    icon !== null ||
    logo !== null ||
    (Object.keys(baseline) as (keyof BrandingValues)[]).some((key) => values[key] !== baseline[key]);

  // Beim Schließen oder Neuladen der Seite nachfragen, solange etwas vorgemerkt ist.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Ergebnis steht oben, der Speichern-Knopf unten.
  useEffect(() => {
    if (result) status.current?.scrollIntoView({ block: "nearest" });
  }, [result]);

  // Feldfehler: Fokus auf das erste betroffene Feld.
  // Nur nach dem Speichern, nicht beim Tippen in einem anderen Feld.
  const focusError = useRef(false);
  useEffect(() => {
    if (!focusError.current || !Object.values(errors).some(Boolean)) return;
    focusError.current = false;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [errors]);

  // Vorschau-Adressen freigeben, sobald ein Bild ersetzt oder die Seite verlassen wird.
  const iconUrl = icon && icon !== "remove" ? icon.url : null;
  const logoUrl = logo && logo !== "remove" ? logo.url : null;
  useEffect(() => () => void (iconUrl && URL.revokeObjectURL(iconUrl)), [iconUrl]);
  useEffect(() => () => void (logoUrl && URL.revokeObjectURL(logoUrl)), [logoUrl]);

  const set = (key: keyof BrandingValues, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setResult(null);
    // Wer nach dem Zurücksetzen Name oder Farbe ändert, will sie behalten.
    if (["displayName", "shortName", "iconBackground", "accentColor"].includes(key)) setReset(false);
  };
  const changeImage = () => {
    setReset(false);
    setResult(null);
  };
  const open = (kind: DialogKind | "preview" | "reset") =>
    setDialog((d) => ({ kind, open: true, n: d.n + 1 }));
  const close = () => setDialog((d) => ({ ...d, open: false }));

  const applyReset = () => {
    const standard = initialValues(null, tenantName);
    setValues((v) => ({ ...standard, address: v.address, phone: v.phone, email: v.email }));
    setIcon(savedIcon ? "remove" : null);
    setLogo(savedLogo ? "remove" : null);
    setReset(true);
    setErrors({});
    setResult(null);
  };

  const save = async () => {
    if (busy) return;
    const missing = requiredErrors(values, reset);
    focusError.current = true;
    setErrors(missing);
    setResult(null);
    if (Object.keys(missing).length > 0) return;
    setSending(true);
    try {
      const response = await fetch("/api/betrieb", {
        method: "POST",
        body: brandingFormData({ values, icon, logo, reset }),
      });
      if (response.ok) {
        // In einem Übergang: die vorgemerkten Bilder verschwinden erst, wenn die neuen da sind.
        startRefresh(() => {
          router.refresh();
          setValues((v) => ({
            ...v,
            displayName: v.displayName.trim(),
            shortName: v.shortName.trim(),
            // Der Server speichert die Standardfarbe als „keine eigene“.
            accentColor: savedAccent(v.accentColor),
            address: v.address.trim(),
            phone: v.phone.trim(),
          }));
          setIcon(null);
          setLogo(null);
          setReset(false);
          setResult({ ok: true });
        });
        return;
      }
      const body: { field?: string; problem?: ImageProblem } =
        response.status === 422 ? await response.json() : {};
      if (body.problem) {
        setResult({ ok: false, message: IMAGE_PROBLEM_TEXT[body.problem] });
      } else if (body.field && body.field in FIELD_ERROR_TEXT) {
        const field = body.field as keyof BrandingValues;
        setErrors({ [field]: FIELD_ERROR_TEXT[field] });
      } else setResult({ ok: false, message: failure(response.status) });
    } catch {
      setResult({
        ok: false,
        message: "Keine Verbindung. Ihre Eingaben sind noch da. Bitte versuchen Sie es erneut.",
      });
    } finally {
      setSending(false);
    }
  };

  const preview: IconPreview =
    icon && icon !== "remove"
      ? { kind: "picked", image: icon }
      : icon === null && savedIcon
        ? { kind: "saved", src: savedIcon }
        : // Ohne eigenes Symbol: ohne eigenen Namen das MalerHub-Zeichen, sonst Initialen.
          reset || (!saved?.displayName && !dirty)
          ? { kind: "default" }
          : { kind: "initials" };
  const hasIcon = preview.kind === "picked" || preview.kind === "saved";
  const logoSrc = logo === "remove" ? null : (logo?.url ?? savedLogo);

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex flex-col gap-4 md:gap-6"
    >
      <div ref={status} className="flex flex-col gap-3 empty:hidden">
        {result?.ok === false && <Notice tone="error">{result.message}</Notice>}
        {result?.ok && !dirty && (
          <Notice tone="success">
            <p className="font-semibold">Änderungen gespeichert.</p>
            <p>
              Auf Handys mit installierter App kann das alte Symbol bleiben. Falls nötig, entfernen Sie die
              App vom Startbildschirm und fügen Sie sie erneut hinzu.
            </p>
          </Notice>
        )}
        {dirty && !busy && <Notice>Sie haben ungespeicherte Änderungen.</Notice>}
      </div>

      <Section title="Name">
        <div className="grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
          <TextField
            label="Anzeigename"
            name="displayName"
            counter
            required
            maxLength={DISPLAY_NAME_MAX}
            value={values.displayName}
            error={errors.displayName}
            onChange={(e) => set("displayName", e.currentTarget.value)}
          />
          <TextField
            label="Kurzname"
            name="shortName"
            counter
            required
            maxLength={SHORT_NAME_MAX}
            value={values.shortName}
            error={errors.shortName}
            onChange={(e) => set("shortName", e.currentTarget.value)}
          />
        </div>
        <p className="text-base text-muted">
          Der Anzeigename steht auf Einladungen und Dokumenten. Der Kurzname steht unter dem App-Symbol.
        </p>
      </Section>

      <Section title="Symbol und Logo">
        <p className="text-base text-muted">
          PNG, JPEG oder WebP bis 5 MB. Das Symbol muss quadratisch und mindestens 512 × 512 Pixel groß sein.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <ImageSlot
            label="Symbol"
            uploadLabel={hasIcon ? "Symbol ändern" : "Symbol hochladen"}
            removeLabel="Symbol entfernen"
            empty="Noch kein Symbol"
            onUpload={() => open("icon")}
            onRemove={
              hasIcon
                ? () => {
                    setIcon(savedIcon ? "remove" : null);
                    changeImage();
                  }
                : undefined
            }
          >
            {hasIcon && (
              <IconTile
                icon={preview}
                name={values.displayName}
                background={values.iconBackground}
                className="size-20 rounded-2xl"
              />
            )}
          </ImageSlot>
          <div className="border-t border-line pt-4 md:border-t-0 md:pt-0">
            <ImageSlot
              label="Breites Logo"
              uploadLabel={logoSrc ? "Breites Logo ändern" : "Breites Logo hochladen"}
              removeLabel="Breites Logo entfernen"
              empty="Noch kein Logo"
              onUpload={() => open("logo")}
              onRemove={
                logoSrc
                  ? () => {
                      setLogo(savedLogo ? "remove" : null);
                      changeImage();
                    }
                  : undefined
              }
            >
              {logoSrc && (
                // biome-ignore lint/performance/noImgElement: fertig skaliertes oder lokales Bild
                <img src={logoSrc} alt="Vorschau des Logos" className="max-h-20 max-w-full object-contain" />
              )}
            </ImageSlot>
          </div>
        </div>
        <div className="flex flex-col items-start gap-3 border-t border-line pt-4 md:flex-row md:items-center md:justify-between">
          <ColorField value={values.iconBackground} onChange={(v) => set("iconBackground", v)} />
          <Button variant="outline" size="compact" className={quiet} onClick={() => open("preview")}>
            <Smartphone aria-hidden="true" className="size-6" />
            App-Symbol ansehen
          </Button>
        </div>
      </Section>

      <Section title="Akzentfarbe" aside="Optional">
        <AccentField
          value={values.accentColor}
          error={errors.accentColor}
          onChange={(v) => set("accentColor", v)}
        />
      </Section>

      <Section title="Kontaktdaten" aside="Optional">
        <TextField
          label="Anschrift"
          name="address"
          autoComplete="street-address"
          maxLength={200}
          value={values.address}
          error={errors.address}
          onChange={(e) => set("address", e.currentTarget.value)}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label="Telefon"
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={40}
            value={values.phone}
            error={errors.phone}
            onChange={(e) => set("phone", e.currentTarget.value)}
          />
          <TextField
            label="E-Mail"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={120}
            value={values.email}
            error={errors.email}
            onChange={(e) => set("email", e.currentTarget.value.trim())}
          />
        </div>
        <p className="text-base text-muted">Diese Angaben erscheinen im Kopf Ihrer PDF-Dokumente.</p>
      </Section>

      <div className="flex flex-col items-start gap-3 md:flex-row md:items-center md:justify-between">
        <Button variant="outline" className={quiet} onClick={() => open("reset")}>
          <RotateCcw aria-hidden="true" className="size-6" />
          Auf Standard zurücksetzen
        </Button>
        <Button type="submit" busy={busy} className="w-auto">
          <Save aria-hidden="true" className="size-6" />
          {busy ? "Wird gespeichert …" : "Änderungen speichern"}
        </Button>
      </div>

      {(dialog.kind === "icon" || dialog.kind === "logo") && (
        <ImageDialog
          key={dialog.n}
          kind={dialog.kind}
          open={dialog.open}
          onClose={close}
          background={values.iconBackground}
          onPickIcon={(image, background) => {
            setIcon(image);
            setValues((v) => ({ ...v, iconBackground: background }));
            changeImage();
          }}
          onPickLogo={(image) => {
            setLogo(image);
            changeImage();
          }}
        />
      )}
      <PreviewDialog
        open={dialog.open && dialog.kind === "preview"}
        onClose={close}
        icon={preview}
        background={values.iconBackground}
        displayName={values.displayName}
        shortName={values.shortName}
        colorPending={preview.kind === "saved" && values.iconBackground !== baseline.iconBackground}
      />
      <DialogSheet
        open={dialog.open && dialog.kind === "reset"}
        onOpenChange={(next) => !next && close()}
        title="Auf Standard zurücksetzen?"
        description="Name, Kurzname, Symbol, Logo, Hintergrundfarbe und Akzentfarbe werden auf den MalerHub-Standard zurückgesetzt."
      >
        <Notice>Ihre Kontaktdaten bleiben erhalten. Die Änderung gilt erst nach dem Speichern.</Notice>
        <Button
          onClick={() => {
            close();
            applyReset();
          }}
        >
          <RotateCcw aria-hidden="true" className="size-6" />
          Auf Standard zurücksetzen
        </Button>
        <Button variant="secondary" onClick={close}>
          Abbrechen
        </Button>
      </DialogSheet>
    </form>
  );
}

function Section({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-xl font-bold">
          {title}
        </h2>
        {aside && <span className="text-base text-muted">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** Vorschaufeld mit Hochladen und Entfernen. Bilder liegen auch im dunklen Design auf Weiß. */
function ImageSlot({
  label,
  uploadLabel,
  removeLabel,
  empty,
  onUpload,
  onRemove,
  children,
}: {
  label: string;
  uploadLabel: string;
  removeLabel: string;
  empty: string;
  onUpload: () => void;
  onRemove?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-semibold">{label}</h3>
      <div
        className={cn(
          "flex h-28 items-center justify-center rounded-xl border border-line p-3",
          children ? "bg-white" : "bg-surface",
        )}
      >
        {children || <span className="text-base text-muted">{empty}</span>}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" size="compact" className="min-w-0 flex-1" onClick={onUpload}>
          <Upload aria-hidden="true" className="size-6 shrink-0" />
          {uploadLabel}
        </Button>
        {onRemove && (
          <Button
            variant="secondary"
            size="compact"
            className="w-12 shrink-0 px-0"
            aria-label={removeLabel}
            onClick={onRemove}
          >
            <Trash2 aria-hidden="true" className="size-6" />
          </Button>
        )}
      </div>
    </div>
  );
}
