"use client";
import type { ReportKind } from "@malerhub/db";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CameraCapture } from "@/components/camera-capture";
import { Button, Notice } from "@/components/ui";
import { enqueueUpload, outboxDb } from "@/lib/outbox/outbox";
import { OUTBOX_CHANGED } from "@/lib/outbox/protocol";
import { normalizePhoto, PHOTO_ERROR_TEXT, PhotoError } from "@/lib/photo-normalize";
import { KIND_HINT, KIND_LABEL, MAX_TEXT_LENGTH, REPORT_KINDS, REPORT_UPLOAD_URL } from "../domain";

const ARRIVED_TEXT = "Danke! Die Meldung ist angekommen.";
const field = "min-h-14 w-full rounded-xl border-2 border-line-strong px-4 text-lg";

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
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [outbox, setOutbox] = useState({ pending: 0, failed: 0 });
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
      setMessage((m) => (m?.tone === "success" ? { tone: "success", text: ARRIVED_TEXT } : m));
      if (refreshOnArrival) router.refresh();
    }
    lastPending.current = next.pending;
    lastFailed.current = next.failed;
    setOutbox(next);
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
    if (!kind || text.trim() === "") {
      setMessage({ tone: "error", text: "Bitte Art wählen und kurz beschreiben, was los ist." });
      return;
    }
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
        tone: "success",
        text: navigator.onLine
          ? "Danke! Die Meldung wird gesendet."
          : "Danke! Kein Netz. Die Meldung wird gesendet, sobald Netz da ist und die App offen ist.",
      });
      await refreshPending();
    } catch {
      setMessage({ tone: "error", text: "Die Meldung konnte nicht gespeichert werden. Bitte noch einmal." });
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" aria-label="Neue Meldung">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-xl font-bold">Was möchten Sie melden?</legend>
        {REPORT_KINDS.map((k) => (
          <label
            key={k}
            className={`flex min-h-16 cursor-pointer flex-col justify-center rounded-xl border-2 px-4 py-2 ${kind === k ? "border-accent bg-accent-subtle" : "border-line-strong"}`}
          >
            <span className="flex items-center gap-3 text-lg font-semibold">
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => setKind(k)}
                className="size-6 accent-accent"
              />
              {KIND_LABEL[k]}
            </span>
            <span className="pl-9 text-base text-muted">{KIND_HINT[k]}</span>
          </label>
        ))}
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="text-lg font-semibold">Baustelle</span>
        <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className={`${field} bg-surface`}>
          <option value="">Keine Baustelle (z. B. Lager, Fahrzeug)</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-lg font-semibold">Was ist los?</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_TEXT_LENGTH}
          rows={4}
          required
          className="w-full rounded-xl border-2 border-line-strong p-4 text-lg"
        />
        <span className="text-base text-muted">Bitte keine Namen von Kunden oder Kollegen.</span>
      </label>

      <section className="flex flex-col gap-3" aria-label="Foto">
        <h2 className="text-lg font-semibold">Foto (freiwillig)</h2>
        {photoUrl && (
          <>
            {/* biome-ignore lint/performance/noImgElement: lokale Vorschau (Blob-URL), kein optimierbares Bild */}
            <img src={photoUrl} alt="Foto zur Meldung" className="w-full rounded-xl" />
            <Button variant="secondary" onClick={() => setPhoto(null)}>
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
          <>
            <Button variant="secondary" onClick={() => setCamera(true)}>
              Foto hinzufügen
            </Button>
            <Button variant="secondary" disabled={preparing} onClick={() => pickerRef.current?.click()}>
              {preparing ? "Foto wird vorbereitet …" : "Aus Galerie oder Kamera-App wählen"}
            </Button>
          </>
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
        {sending ? "Wird gespeichert …" : "Meldung abschicken"}
      </Button>
      {outbox.pending > 0 && (
        <Notice>
          {outbox.pending === 1 ? "1 Meldung wartet" : `${outbox.pending} Meldungen warten`} und wird
          gesendet, sobald die App mit Netz offen ist und Sie angemeldet sind.
        </Notice>
      )}
      {outbox.failed > 0 && (
        <Notice tone="error">
          {outbox.failed === 1 ? "1 Meldung konnte" : `${outbox.failed} Meldungen konnten`} nicht gesendet
          werden. Bitte noch einmal melden oder im Büro anrufen. Verwerfen unter „Dieses Handy“.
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
