"use client";
import { Camera, Images, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CameraCapture } from "@/components/camera-capture";
import { Button, Notice } from "@/components/ui";
import { normalizePhoto, PHOTO_ERROR_TEXT, PhotoError } from "@/lib/photo-normalize";

/**
 * Ein Foto auswählen (Live-Kamera, Kamera-App, Galerie oder Datei), als Vorschau zeigen, ersetzen und
 * entfernen. Das Bild wird auf dem Gerät neu erzeugt (höchstens 4096 px, ohne EXIF/GPS).
 */
export function PhotoField({
  noun = "Foto",
  title,
  alt,
  photo,
  existing,
  onChange,
  onPreparing,
  children,
}: {
  noun?: "Foto" | "Bild";
  title: string;
  /** Alternativtext der Vorschau. */
  alt: string;
  photo: Blob | null;
  /** Schon gespeichertes Bild, solange kein neues gewählt ist. */
  existing?: React.ReactNode;
  /** Neues Bild oder `null` für entfernt. */
  onChange: (photo: Blob | null) => void;
  /** Bild wird gerade vorbereitet: solange nicht absenden. */
  onPreparing: (preparing: boolean) => void;
  /** Zusätzliche Felder zum gewählten Bild. */
  children?: React.ReactNode;
}) {
  const [camera, setCamera] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const url = usePreviewUrl(photo);
  const present = photo !== null || existing !== undefined;

  function choose(next: Blob | null) {
    setError(null);
    setCamera(false);
    onChange(next);
  }

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setPreparing(true);
    onPreparing(true);
    try {
      choose(await normalizePhoto(file));
    } catch (e) {
      setError(PHOTO_ERROR_TEXT[e instanceof PhotoError ? e.reason : "failed"]);
    } finally {
      setPreparing(false);
      onPreparing(false);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label={noun}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {url ? (
        // biome-ignore lint/performance/noImgElement: lokale Vorschau (Blob-URL), kein optimierbares Bild
        <img
          src={url}
          alt={alt}
          className="max-h-96 w-auto max-w-full self-start rounded-xl border border-line"
        />
      ) : (
        photo === null && existing
      )}
      {present && children}
      {camera && <CameraCapture confirmLabel={`${noun} verwenden`} onCapture={choose} />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {!camera && (
          <Button variant="secondary" disabled={preparing} onClick={() => setCamera(true)}>
            <Camera aria-hidden="true" className="size-6 shrink-0" />
            {present ? `${noun} neu aufnehmen` : `${noun} hinzufügen`}
          </Button>
        )}
        <Button variant="secondary" disabled={preparing} onClick={() => pickerRef.current?.click()}>
          <Images aria-hidden="true" className="size-6 shrink-0" />
          {preparing
            ? `${noun} wird vorbereitet …`
            : present
              ? `Anderes ${noun} wählen`
              : "Aus Galerie oder Kamera-App wählen"}
        </Button>
        {present && (
          <Button variant="secondary" disabled={preparing} onClick={() => choose(null)}>
            <Trash2 aria-hidden="true" className="size-5" />
            {noun} entfernen
          </Button>
        )}
      </div>
      <input
        ref={pickerRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={pick}
        aria-label={`${noun} auswählen`}
        tabIndex={-1}
      />
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}

/** Blob-URL für die Vorschau, wird beim Wechsel wieder freigegeben. */
function usePreviewUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}
