"use client";
import { useEffect, useRef, useState } from "react";
import { MAX_PHOTO_SIDE, withoutJpegMetadata } from "@/lib/photo-normalize";
import { Button, Notice } from "./ui";

type State =
  | { step: "idle" }
  | { step: "starting" }
  | { step: "live" }
  | { step: "preview"; photo: Blob; url: string }
  | { step: "error"; message: string };

/**
 * Foto direkt mit der Kamera aufnehmen – bewusst **ohne** Galerie-Auswahl.
 * Das Bild wird über ein Canvas neu erzeugt (JPEG), danach werden Metadaten entfernt (Safari schreibt
 * selbst einen EXIF-Block): keine EXIF-Daten, also auch kein Aufnahmeort.
 * Die Kamera startet erst nach einem Tipp und wird nach der Aufnahme sofort beendet.
 */
export function CameraCapture({
  onCapture,
  confirmLabel = "Foto verwenden",
  maxSize = MAX_PHOTO_SIDE,
  quality = 0.85,
}: {
  onCapture: (photo: Blob) => void | Promise<void>;
  confirmLabel?: string;
  /** Längste Bildseite in Pixeln (höchstens 4096, die Grenze der App). */
  maxSize?: number;
  quality?: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<State>({ step: "idle" });

  const stop = () => stopStream(streamRef);
  useEffect(() => () => stopStream(streamRef), []);
  const previewUrl = state.step === "preview" ? state.url : undefined;
  useEffect(() => (previewUrl ? () => URL.revokeObjectURL(previewUrl) : undefined), [previewUrl]);

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState({
        step: "error",
        message: "Dieser Browser kann die Kamera nicht öffnen. Bitte Chrome oder Safari nutzen.",
      });
      return;
    }
    setState({ step: "starting" });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // 4K anfordern; Geräte ohne 4K liefern die beste verfügbare Auflösung (ideal, nicht exakt).
        video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Kein Videoelement");
      video.srcObject = stream;
      await video.play();
      // Erst aufnehmen lassen, wenn das Bild da ist.
      setState({ step: "live" });
    } catch (error) {
      stop();
      setState({ step: "error", message: cameraErrorMessage(error) });
    }
  }

  async function capture() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const scale = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const encoded = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    const photo = encoded ? await withoutJpegMetadata(encoded).catch(() => null) : null;
    // Pixelspeicher sofort freigeben (iPhone begrenzt Canvas-Speicher).
    canvas.width = 0;
    canvas.height = 0;
    stop();
    if (!photo) {
      setState({
        step: "error",
        message: "Das Foto konnte nicht erstellt werden. Bitte noch einmal versuchen.",
      });
      return;
    }
    setState({ step: "preview", photo, url: URL.createObjectURL(photo) });
  }

  async function confirm(photo: Blob) {
    await onCapture(photo);
    setState({ step: "idle" });
  }

  return (
    <div className="flex flex-col gap-3">
      {(state.step === "starting" || state.step === "live") && (
        <video
          ref={videoRef}
          playsInline
          muted
          aria-label="Kamerabild"
          className="aspect-[3/4] w-full rounded-xl bg-black object-cover"
        />
      )}
      {state.step === "preview" && (
        // biome-ignore lint/performance/noImgElement: lokale Vorschau (Blob-URL), kein optimierbares Bild
        <img src={state.url} alt="Aufgenommenes Foto" className="w-full rounded-xl" />
      )}
      {state.step === "error" && <Notice tone="error">{state.message}</Notice>}

      {(state.step === "idle" || state.step === "error") && <Button onClick={start}>Kamera öffnen</Button>}
      {state.step === "starting" && <Button disabled>Kamera startet …</Button>}
      {state.step === "live" && (
        <>
          <Button onClick={capture}>Foto aufnehmen</Button>
          <Button
            variant="secondary"
            onClick={() => {
              stop();
              setState({ step: "idle" });
            }}
          >
            Abbrechen
          </Button>
        </>
      )}
      {state.step === "preview" && (
        <>
          <Button onClick={() => confirm(state.photo)}>{confirmLabel}</Button>
          <Button variant="secondary" onClick={start}>
            Neu aufnehmen
          </Button>
        </>
      )}
    </div>
  );
}

function stopStream(ref: { current: MediaStream | null }) {
  for (const track of ref.current?.getTracks() ?? []) track.stop();
  ref.current = null;
}

function cameraErrorMessage(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Die Kamera ist nicht erlaubt. Bitte in den Einstellungen des Browsers die Kamera für MalerHub erlauben.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Keine Kamera gefunden.";
  if (name === "NotReadableError")
    return "Die Kamera wird gerade von einer anderen App benutzt. Bitte diese schließen.";
  return "Die Kamera konnte nicht geöffnet werden. Bitte noch einmal versuchen.";
}
