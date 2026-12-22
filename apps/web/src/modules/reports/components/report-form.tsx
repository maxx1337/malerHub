"use client";
import type { ReportKind } from "@malerhub/db";
import { Camera, CircleAlert, Images, Send, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CameraCapture } from "@/components/camera-capture";
import { Button, Notice } from "@/components/ui";
import { enqueueUpload, outboxDb } from "@/lib/outbox/outbox";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";
import { normalizePhoto, PHOTO_ERROR_TEXT, PhotoError } from "@/lib/photo-normalize";
import { cn } from "@/lib/utils";
import { KIND_HINT, KIND_LABEL, MAX_TEXT_LENGTH, REPORT_KINDS, REPORT_UPLOAD_URL } from "../domain";
import { KindTile } from "./kind-tile";

const ARRIVED_TEXT = "Danke! Die Meldung ist angekommen.";
const field = "min-h-14 w-full rounded-xl border border-line-strong bg-surface px-4 text-lg";

/** Fehler direkt am Feld (`aria-describedby`), verschwindet mit der nächsten Eingabe. */
function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="flex items-start gap-2 text-base font-semibold text-danger">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      {children}
    </p>
  );
}

/** Meldungen, die noch auf dem Handy liegen: wartend (ohne Netz) bzw. endgültig fehlgeschlagen. */
async function outboxState(ownerId: string): Promise<{ pending: number; failed: number }> {
  const entries = await outboxDb()
    .entries.filter((e) => e.url === REPORT_UPLOAD_URL && e.ownerId === ownerId)
    .toArray();
  const failed = entries.filter((e) => e.status === "failed").length;
  return { pending: entries.length - failed, failed };
}

/**
 * Neue Meldung: Art, Baustelle (optional), kurzer Text und optional ein Foto (Live-Kamera, Kamera-App
 * oder Galerie). Fotos aus Kamera-App und Galerie werden auf dem Handy neu erzeugt (höchstens 4096 px,
 * ohne EXIF/GPS), bevor sie in die Outbox kommen.
 * Abgeschickt wird über die Outbox – ohne Netz wird die Meldung später automatisch gesendet.
 * Outbox statisch importiert: Die Offline-Erfassungsseite (ADR 0026) braucht den Code ohne Netz,
 * nachgeladene Teile lägen nicht sicher im Cache des Service Workers.
 * `refreshOnArrival`: nach dem Senden die Seite vom Server neu laden (Liste „Meine Meldungen“).
 */
export function ReportForm({
  ownerId,
  sites,
  refreshOnArrival = true,
}: {
  ownerId: string;
  sites: { id: string; label: string }[];
  refreshOnArrival?: boolean;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<ReportKind | null>(null);
  const [siteId, setSiteId] = useState("");
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [camera, setCamera] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "success" | "error"; text: string } | null>(null);
  const [errors, setErrors] = useState<{ kind?: string; text?: string }>({});
  const kindRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Sperre gegen Doppeltippen: gilt sofort, der Zustand `sending` erst nach dem nächsten Rendern.
  const locked = useRef(false);
  const [failed, setFailed] = useState(0);
  const lastPending = useRef(0);
  const lastFailed = useRef(0);

  const photoUrl = usePreviewUrl(photo);

  // Baustellenseite: `?baustelle=<id>` wählt die Baustelle vor, `art` und `text` füllen Art und Text vor
  // (z. B. „Material fehlt“ aus der Materialliste). Clientseitig gelesen, weil die Seite offline ohne
  // Serverdaten aus dem Cache kommt (ADR 0026).
  // biome-ignore lint/correctness/useExhaustiveDependencies: nur einmal beim Laden der Seite
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const wanted = query.get("baustelle");
    if (wanted && sites.some((s) => s.id === wanted)) setSiteId(wanted);
    const art = REPORT_KINDS.find((k) => k === query.get("art"));
    if (art) setKind(art);
    const prefill = query.get("text")?.trim();
    if (prefill) setText(prefill.slice(0, MAX_TEXT_LENGTH));
  }, []);

  const refreshPending = useCallback(async () => {
    const next = await outboxState(ownerId);
    // Eine Meldung ist angekommen: Liste vom Server holen.
    if (next.pending < lastPending.current && next.failed <= lastFailed.current) {
      // Statt "wird gesendet" jetzt "angekommen" zeigen (sonst bleibt der alte Hinweis stehen).
      setMessage((m) => (m && m.tone !== "error" ? { tone: "success", text: ARRIVED_TEXT } : m));
      if (refreshOnArrival) router.refresh();
    }
    lastPending.current = next.pending;
    lastFailed.current = next.failed;
    setFailed(next.failed);
  }, [ownerId, router, refreshOnArrival]);

  useEffect(() => {
    void refreshPending();
    window.addEventListener(OUTBOX_CHANGED, refreshPending);
    return () => window.removeEventListener(OUTBOX_CHANGED, refreshPending);
  }, [refreshPending]);

  async function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoError(null);
    setPreparing(true);
    try {
      setPhoto(await normalizePhoto(file));
      setCamera(false);
    } catch (error) {
      setPhotoError(PHOTO_ERROR_TEXT[error instanceof PhotoError ? error.reason : "failed"]);
    } finally {
      setPreparing(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked.current) return;
    if (!kind || text.trim() === "") {
      setMessage(null);
      setErrors({
        kind: kind ? undefined : "Bitte wählen Sie aus, was Sie melden möchten.",
        text: text.trim() ? undefined : "Bitte beschreiben Sie kurz, was los ist.",
      });
      (kind ? textRef : kindRef).current?.focus();
      return;
    }
    locked.current = true;
    setSending(true);
    try {
      await enqueueUpload({
        ownerId,
        url: REPORT_UPLOAD_URL,
        fields: { kind, siteId, text: text.trim() },
        ...(photo ? { file: photo, fileName: "meldung.jpg" } : {}),
      });
      setKind(null);
      setSiteId("");
      setText("");
      setPhoto(null);
      setCamera(false);
      setMessage({
        // Noch nicht im Büro: kein Erfolg, erst „angekommen“ ist grün.
        tone: "info",
        text: navigator.onLine
          ? "Danke! Die Meldung wird gesendet."
          : "Kein Netz. Die Meldung liegt auf diesem Handy und wird gesendet, sobald Netz da ist und die App offen ist.",
      });
      await refreshPending();
    } catch {
      setMessage({ tone: "error", text: "Die Meldung konnte nicht gespeichert werden. Bitte noch einmal." });
    } finally {
      locked.current = false;
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6" aria-label="Neue Meldung">
      <fieldset className="flex min-w-0 flex-col" aria-describedby={errors.kind ? "art-fehler" : undefined}>
        <legend className="mb-3 text-xl font-bold">Was möchten Sie melden?</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {REPORT_KINDS.map((k, i) => (
            <label
              key={k}
              className={cn(
                "flex min-h-18 cursor-pointer items-start gap-3 rounded-xl border p-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                kind === k
                  ? "border-accent bg-accent-subtle ring-1 ring-accent"
                  : "border-line-strong bg-surface hover:bg-surface-2",
              )}
            >
              <KindTile kind={k} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-lg leading-snug font-bold">{KIND_LABEL[k]}</span>
                <span className="text-base leading-snug text-muted">{KIND_HINT[k]}</span>
              </span>
              <input
                ref={i === 0 ? kindRef : undefined}
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => {
                  setKind(k);
                  setErrors((e) => ({ ...e, kind: undefined }));
                }}
                className="mt-0.5 size-6 shrink-0 accent-accent outline-none"
              />
            </label>
          ))}
        </div>
        {errors.kind && (
          <div className="mt-3" role="alert">
            <FieldError id="art-fehler">{errors.kind}</FieldError>
          </div>
        )}
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="text-lg font-semibold">Baustelle</span>
        <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className={field}>
          <option value="">Keine Baustelle (z. B. Lager, Fahrzeug)</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-col gap-1">
        <label htmlFor="meldung-text" className="text-lg font-semibold">
          Was ist los?
        </label>
        <textarea
          id="meldung-text"
          ref={textRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setErrors((prev) => ({ ...prev, text: undefined }));
          }}
          maxLength={MAX_TEXT_LENGTH}
          rows={4}
          aria-required="true"
          aria-invalid={errors.text ? true : undefined}
          aria-describedby={errors.text ? "text-fehler text-hinweis" : "text-hinweis"}
          className={cn(field, "py-3", errors.text && "border-danger ring-1 ring-danger")}
        />
        {errors.text && (
          <div role="alert">
            <FieldError id="text-fehler">{errors.text}</FieldError>
          </div>
        )}
        <span id="text-hinweis" className="text-base text-muted">
          Bitte keine Namen von Kunden oder Kollegen.
        </span>
      </div>

      <section className="flex flex-col gap-3" aria-label="Foto">
        <h2 className="text-lg font-semibold">Foto (freiwillig)</h2>
        {photoUrl && (
          <>
            {/* biome-ignore lint/performance/noImgElement: lokale Vorschau (Blob-URL), kein optimierbares Bild */}
            <img
              src={photoUrl}
              alt="Foto zur Meldung"
              className="max-h-96 w-auto max-w-full self-start rounded-xl border border-line"
            />
            <Button variant="secondary" onClick={() => setPhoto(null)}>
              <Trash2 aria-hidden="true" className="size-5" />
              Foto entfernen
            </Button>
          </>
        )}
        {!photo && camera && (
          <CameraCapture
            confirmLabel="Foto verwenden"
            onCapture={(p) => {
              setPhoto(p);
              setCamera(false);
            }}
          />
        )}
        {!photo && !camera && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Button variant="secondary" onClick={() => setCamera(true)}>
              <Camera aria-hidden="true" className="size-6 shrink-0" />
              Foto hinzufügen
            </Button>
            <Button variant="secondary" disabled={preparing} onClick={() => pickerRef.current?.click()}>
              <Images aria-hidden="true" className="size-6 shrink-0" />
              {preparing ? "Foto wird vorbereitet …" : "Aus Galerie oder Kamera-App wählen"}
            </Button>
          </div>
        )}
        <input
          ref={pickerRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={pick}
          aria-label="Foto auswählen"
          tabIndex={-1}
        />
        {photoError && <Notice tone="error">{photoError}</Notice>}
      </section>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" disabled={sending || preparing}>
        <Send aria-hidden="true" className="size-5" />
        {sending ? "Wird gespeichert …" : "Meldung abschicken"}
      </Button>
      {failed > 0 && (
        <Notice tone="error">
          {failed === 1 ? "1 Meldung konnte" : `${failed} Meldungen konnten`} nicht gesendet werden. Bitte
          noch einmal melden oder im Büro anrufen. Verwerfen unter „Dieses Gerät“.
        </Notice>
      )}
    </form>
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
