"use client";
import { Expand } from "lucide-react";
import { useRef, useState } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { ZoomablePhoto } from "@/components/zoomable-photo";
import type { PhotoVariant } from "../domain";

/** Liefert eine frisch signierte Adresse oder `null`, wenn es das Bild nicht mehr gibt. */
export type PhotoUrlAction = (photoId: string, variant: PhotoVariant) => Promise<string | null>;

/**
 * Bild eines Aushangs: Vorschau, ein Tipp öffnet die große Ansicht. Die Adressen gelten nur 120 s,
 * deshalb holt die große Ansicht beim Öffnen eine neue, und nach einem Ladefehler wird einmal von
 * selbst mit neuer Adresse geladen. Aufrufer setzen `key` auf die Bild-ID.
 */
export function AnnouncementPhoto({
  photo,
  thumbUrl,
  title,
  urlAction,
}: {
  photo: { id: string; alt: string };
  thumbUrl: string;
  title: string;
  urlAction: PhotoUrlAction;
}) {
  // Nur die erste Adresse: Jede Live-Aktualisierung signiert neu und würde das Bild erneut laden.
  // `attempt` als `key`: Eine in derselben Sekunde neu signierte Adresse ist gleich und lüde sonst nicht neu.
  const [thumb, setThumb] = useState<{ url: string | null; attempt: number }>({ url: thumbUrl, attempt: 0 });
  const failedAttempt = useRef(-1);
  const openButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<string | "loading" | null>("loading");

  const fetchUrl = (variant: PhotoVariant) => urlAction(photo.id, variant).catch(() => null);

  async function loadFull() {
    setFull("loading");
    setFull(await fetchUrl("photo"));
  }

  async function loadThumb() {
    const url = await fetchUrl("thumb");
    setThumb((t) => ({ url, attempt: t.attempt + 1 }));
  }

  function onThumbError() {
    // Je Versuch nur einmal (Ereignis und Prüfung beim Einhängen können beide kommen).
    if (failedAttempt.current === thumb.attempt) return;
    failedAttempt.current = thumb.attempt;
    if (thumb.attempt === 0) void loadThumb();
    else setThumb((t) => ({ ...t, url: null }));
  }

  if (!thumb.url) return <LoadError onRetry={loadThumb} />;
  return (
    <>
      <button
        ref={openButton}
        type="button"
        aria-label={`Bild vergrößern: ${photo.alt}`}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          void loadFull();
        }}
        className="flex min-h-14 max-w-full cursor-zoom-in flex-col items-start gap-2 self-start rounded-xl focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {/* biome-ignore lint/performance/noImgElement: kurzlebige signierte URL, darf nicht optimiert/gecacht werden */}
        <img
          key={thumb.attempt}
          // Fehler vor dem Start von React (Seite kommt fertig vom Server) meldet `onError` nicht mehr.
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) onThumbError();
          }}
          src={thumb.url}
          alt={photo.alt}
          onError={onThumbError}
          className="max-h-96 w-auto max-w-full rounded-xl border border-line"
        />
        <span className="flex items-center gap-2 text-base font-semibold text-accent underline">
          <Expand aria-hidden="true" className="size-5" />
          Bild vergrößern
        </span>
      </button>
      <DialogSheet open={open} onOpenChange={setOpen} title={title} wide returnFocus={openButton}>
        {full === "loading" ? (
          <p role="status" className="py-12 text-center text-lg text-muted">
            Bild wird geladen …
          </p>
        ) : full ? (
          <ZoomablePhoto fit src={full} alt={photo.alt} onError={() => setFull(null)} />
        ) : (
          <LoadError onRetry={loadFull} />
        )}
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Schließen
        </Button>
      </DialogSheet>
    </>
  );
}

function LoadError({ onRetry }: { onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <Notice tone="warning">Das Bild konnte nicht geladen werden.</Notice>
      <Button
        variant="secondary"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          await onRetry();
          setBusy(false);
        }}
      >
        Bild neu laden
      </Button>
    </div>
  );
}
