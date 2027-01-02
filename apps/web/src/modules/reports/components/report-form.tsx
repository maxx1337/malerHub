"use client";
import type { ReportKind } from "@malerhub/db";
import { berlinDay } from "@malerhub/shared/berlin";
import { CircleAlert, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { inputClass } from "@/components/form";
import { PhotoField } from "@/components/photo-field";
import { Button, Notice } from "@/components/ui";
import { enqueueUpload, outboxDb } from "@/lib/outbox/outbox";
import { OUTBOX_CHANGED, REPORT_UPLOAD_URL } from "@/lib/outbox/protocol";
import { cn } from "@/lib/utils";
import {
  groupSiteOptions,
  KIND_HINT,
  KIND_LABEL,
  MAX_TEXT_LENGTH,
  REPORT_KINDS,
  type SiteOption,
} from "../domain";
import { KindTile } from "./kind-tile";
import { useCanRecord, VoiceInput } from "./voice-input";

const ARRIVED_TEXT = "Danke! Die Meldung ist angekommen.";

/** Fehler direkt am Feld (`aria-describedby`), verschwindet mit der nächsten Eingabe. */
function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="flex items-start gap-2 text-base font-semibold text-danger">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      {children}
    </p>
  );
}

/** Heutiger Tag, neu geprüft beim Zurückkehren: Die Seite kann ohne Netz über Nacht offen bleiben. */
const berlinToday = () => berlinDay(new Date());
function onVisibility(check: () => void) {
  document.addEventListener("visibilitychange", check);
  return () => document.removeEventListener("visibilitychange", check);
}

function SiteOptions({ sites }: { sites: readonly SiteOption[] }) {
  return sites.map((s) => (
    <option key={s.id} value={s.id}>
      {s.label}
    </option>
  ));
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
 * `sites`: eingeplante Baustellen stehen oben, vorausgewählt wird keine (falsche Zuordnung fiele kaum auf).
 * `refreshOnArrival`: nach dem Senden die Seite vom Server neu laden (Liste „Meine Meldungen“).
 * `voice`: Spracheingabe ist eingerichtet (ADR 0042).
 */
export function ReportForm({
  ownerId,
  sites,
  refreshOnArrival = true,
  voice = false,
}: {
  ownerId: string;
  sites: SiteOption[];
  refreshOnArrival?: boolean;
  voice?: boolean;
}) {
  const router = useRouter();
  const today = useSyncExternalStore(onVisibility, berlinToday, berlinToday);
  const [kind, setKind] = useState<ReportKind | null>(null);
  const [siteId, setSiteId] = useState("");
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preparing, setPreparing] = useState(false);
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
  const canRecord = useCanRecord();
  const speech = voice && canRecord;
  // Aufnahme läuft oder ihr Text steht noch nicht im Feld.
  const [recording, setRecording] = useState(false);
  // Nach dem Abschicken beginnt die Spracheingabe von vorn.
  const [sentCount, setSentCount] = useState(0);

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

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked.current || recording) return;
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
      setSentCount((n) => n + 1);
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
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-3">
          {REPORT_KINDS.map((k, i) => (
            <label
              key={k}
              className={cn(
                "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3 py-1.5 md:min-h-18 md:items-start md:p-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                kind === k
                  ? "border-accent bg-accent-subtle ring-1 ring-accent"
                  : "border-line-strong bg-surface hover:bg-surface-2",
              )}
            >
              <KindTile kind={k} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-lg leading-snug font-bold">{KIND_LABEL[k]}</span>
                {/* Am Handy nur zur gewählten Art, damit alle Arten auf einen Blick passen. */}
                <span className={cn("text-base leading-snug text-muted", kind !== k && "max-md:sr-only")}>
                  {KIND_HINT[k]}
                </span>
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
        <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className={inputClass}>
          <option value="">Keine Baustelle (z. B. Lager, Fahrzeug)</option>
          {groupSiteOptions(sites, today).map((group) =>
            group.label ? (
              <optgroup key={group.label} label={group.label}>
                <SiteOptions sites={group.sites} />
              </optgroup>
            ) : (
              <SiteOptions key="alle" sites={group.sites} />
            ),
          )}
        </select>
      </label>

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <label htmlFor="meldung-text" className="text-lg font-semibold">
            Was ist los?
          </label>
          <span id="text-anzahl" className="text-base text-muted tabular-nums">
            {text.length} / {MAX_TEXT_LENGTH}
          </span>
        </div>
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
          placeholder={speech ? "Hier tippen oder auf „Sprechen“ drücken" : undefined}
          aria-required="true"
          aria-invalid={errors.text ? true : undefined}
          aria-describedby={cn(errors.text && "text-fehler", "text-hinweis text-anzahl")}
          className={cn(inputClass, "py-3", errors.text && "border-danger ring-1 ring-danger")}
        />
        {errors.text && (
          <div role="alert">
            <FieldError id="text-fehler">{errors.text}</FieldError>
          </div>
        )}
        <span id="text-hinweis" className="text-base text-muted">
          Bitte keine Namen von Kunden oder Kollegen.
        </span>
        {speech && (
          <div className="mt-2">
            <VoiceInput
              key={sentCount}
              text={text}
              onText={(next) => {
                setText(next);
                setErrors((prev) => ({ ...prev, text: undefined }));
              }}
              onBlocking={setRecording}
            />
          </div>
        )}
      </div>

      <PhotoField
        title="Foto (optional)"
        alt="Foto zur Meldung"
        photo={photo}
        onChange={setPhoto}
        onPreparing={setPreparing}
      />

      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Button type="submit" busy={sending} disabled={preparing || recording}>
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
