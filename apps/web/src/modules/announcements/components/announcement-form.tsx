"use client";
import { useRouter } from "next/navigation";
import { type FormEvent, useActionState, useEffect, useRef, useState } from "react";
import { checkboxClass, Field, inputClass } from "@/components/form";
import { FormattedTextarea } from "@/components/formatted-textarea";
import { keepInput } from "@/components/keep-input";
import { PhotoField } from "@/components/photo-field";
import { Button, Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { discardUpload, enqueueUpload, uploadState } from "@/lib/outbox/outbox";
import {
  ANNOUNCEMENT_UPLOAD_URL,
  IDEMPOTENCY_HEADER,
  OUTBOX_CHANGED,
  OUTBOX_OWNER_HEADER,
} from "@/lib/outbox/protocol";
import { cn } from "@/lib/utils";
import { MAX_ALT_LENGTH, MAX_BODY_LENGTH, MAX_TITLE_LENGTH } from "../domain";
import { AnnouncementPhoto, type PhotoUrlAction } from "./announcement-photo";

type FormState = { ok: false; message: string } | null;
type Message = { tone: "info" | "error"; text: string } | null;

export interface AnnouncementInitial {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  expiresOn: string | null;
  revision: number;
  photo: { id: string; alt: string; thumbUrl: string } | null;
}

const FILE_NAME = "aushang.jpg";
const OFFLINE = "Keine Verbindung. Es wurde nichts gespeichert. Bitte noch einmal versuchen.";

const UPLOAD_ERROR: Record<number, string> = {
  401: "Sie sind nicht mehr angemeldet. Bitte in einem neuen Tab anmelden und dann noch einmal speichern.",
  403: "Dafür haben Sie keine Berechtigung.",
  409: "Auf diesem Gerät ist jetzt eine andere Person angemeldet.",
  413: "Das Bild ist zu groß. Bitte ein kleineres Bild wählen.",
  415: "Das Bild kann nicht gelesen werden. Bitte ein anderes Bild wählen.",
  429: "Zu viele Bilder in kurzer Zeit. Bitte in einigen Minuten noch einmal versuchen.",
};

/**
 * Aushang schreiben oder ändern, optional mit einem Bild.
 * - Ohne neues Bild: Server Action.
 * - Neuer Aushang mit Bild: Outbox, ohne Netz wird er später gesendet. Das Formular bleibt stehen, bis
 *   der Server bestätigt hat, damit nach einer Ablehnung nichts verloren ist.
 * - Neues Bild an einem bestehenden Aushang: direkter Upload. Wer die Seite verlässt, bricht ihn ab.
 */
export function AnnouncementForm({
  action,
  initial,
  ownerId,
  photoUrlAction,
  submitLabel,
  today,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  initial?: AnnouncementInitial;
  ownerId: string;
  photoUrlAction: PhotoUrlAction;
  submitLabel: string;
  today: string;
}) {
  const router = useRouter();
  const [state, formAction, saving] = useActionState<FormState, FormData>(action, null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [removed, setRemoved] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  // Gilt sofort, der Zustand erst nach dem nächsten Rendern (Doppeltippen).
  const locked = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const [queued, setQueued] = useState<string | null>(null);
  const rejected = useRef<string | null>(null);
  const kept = initial?.photo && !removed ? initial.photo : null;
  const pending = saving || uploading;

  useEffect(() => () => abort.current?.abort(), []);

  function unlock(next: Message) {
    locked.current = false;
    setUploading(false);
    setMessage(next);
  }

  // Neuer Aushang mit Bild: auf die Bestätigung des Servers warten.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `unlock` setzt nur Zustand
  useEffect(() => {
    if (!queued) return;
    const check = async () => {
      const current = await uploadState(queued);
      if (current === "sent") {
        router.push("/aushaenge");
        router.refresh();
      } else if (current === "failed") {
        rejected.current = queued;
        setQueued(null);
        unlock({
          tone: "error",
          text: "Der Aushang wurde nicht veröffentlicht. Bitte Angaben und Bild prüfen und noch einmal senden.",
        });
      } else if (!navigator.onLine) {
        setMessage({
          tone: "info",
          text: "Kein Netz. Der Aushang liegt auf diesem Gerät und wird veröffentlicht, sobald Netz da ist und die App offen ist.",
        });
      } else {
        setMessage(null);
      }
    };
    void check();
    const events = [OUTBOX_CHANGED, "offline", "online"];
    for (const name of events) window.addEventListener(name, check);
    return () => {
      for (const name of events) window.removeEventListener(name, check);
    };
  }, [queued, router]);

  async function publish(fields: Record<string, string>, file: Blob) {
    try {
      if (rejected.current) await discardUpload(rejected.current);
      rejected.current = null;
      setQueued(
        await enqueueUpload({ ownerId, url: ANNOUNCEMENT_UPLOAD_URL, fields, file, fileName: FILE_NAME }),
      );
    } catch {
      unlock({ tone: "error", text: "Der Aushang konnte nicht gespeichert werden. Bitte noch einmal." });
    }
  }

  async function replacePhoto(id: string, data: FormData, file: Blob) {
    data.set("file", file, FILE_NAME);
    abort.current = new AbortController();
    try {
      const res = await fetch(`${ANNOUNCEMENT_UPLOAD_URL}/${id}`, {
        method: "POST",
        body: data,
        headers: { [IDEMPOTENCY_HEADER]: crypto.randomUUID(), [OUTBOX_OWNER_HEADER]: ownerId },
        signal: abort.current.signal,
      });
      if (res.ok) {
        router.push("/aushaenge");
        router.refresh();
        return;
      }
      const body: { message?: string } | null = await res.json().catch(() => null);
      const text =
        body?.message ?? UPLOAD_ERROR[res.status] ?? "Speichern hat nicht geklappt. Bitte noch einmal.";
      unlock({ tone: "error", text });
    } catch {
      if (!abort.current.signal.aborted) unlock({ tone: "error", text: OFFLINE });
    }
  }

  /** Nur mit neuem Bild, alles andere geht über die Server Action. */
  function submitPhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!photo || pending || preparing || locked.current) return;
    const data = new FormData(event.currentTarget);
    setMessage(null);
    locked.current = true;
    setUploading(true);
    if (initial) return void replacePhoto(initial.id, data, photo);
    const fields: Record<string, string> = {};
    for (const [name, value] of data) if (typeof value === "string") fields[name] = value;
    void publish(fields, photo);
  }

  const shown = message ?? (state && !saving ? { tone: "error" as const, text: state.message } : null);
  return (
    <form
      action={formAction}
      onSubmit={photo ? submitPhoto : keepInput(formAction, pending)}
      className={cn(card, "flex flex-col gap-4 p-4 md:p-6")}
    >
      {initial && <input type="hidden" name="revision" value={initial.revision} />}
      {removed && <input type="hidden" name="photo" value="remove" />}
      {/* `contents`: nur zum Sperren, solange der Upload läuft (gesendet ist schon, was hier steht). */}
      <fieldset disabled={uploading} className="contents">
        <Field label="Überschrift">
          <input
            name="title"
            required
            maxLength={MAX_TITLE_LENGTH}
            defaultValue={initial?.title}
            autoComplete="off"
            className={inputClass}
          />
        </Field>
        <FormattedTextarea
          label="Text"
          name="body"
          defaultValue={initial?.body}
          maxLength={MAX_BODY_LENGTH}
          hint="Bitte keine Gesundheits- oder Privatangaben über Personen."
        />
        <PhotoField
          noun="Bild"
          title="Bild (optional)"
          alt="Vorschau des neuen Bildes"
          photo={photo}
          existing={
            kept ? (
              <AnnouncementPhoto
                key={kept.id}
                photo={kept}
                thumbUrl={kept.thumbUrl}
                title={initial?.title ?? ""}
                urlAction={photoUrlAction}
              />
            ) : undefined
          }
          onChange={(next) => {
            // „Entfernen“ nimmt zuerst das neu gewählte Bild zurück, dann erst das gespeicherte.
            if (!next && !photo) setRemoved(true);
            setPhoto(next);
            setMessage(null);
          }}
          onPreparing={setPreparing}
        >
          <Field
            label="Was ist auf dem Bild zu sehen?"
            hint="Zum Beispiel: Lageplan mit Treffpunkt am Tor 2. Wird vorgelesen, wenn jemand das Bild nicht sehen kann."
          >
            <input
              name="photoAlt"
              required
              maxLength={MAX_ALT_LENGTH}
              defaultValue={kept?.alt}
              autoComplete="off"
              className={inputClass}
            />
          </Field>
        </PhotoField>
        <p className="text-base text-muted">
          Alle im Betrieb sehen das Bild. Bitte nur Sachen zeigen: keine erkennbaren Personen, keine
          Kennzeichen, keine privaten Angaben und keine Kundendaten.
        </p>
        <label className="flex min-h-14 items-center gap-3 text-lg">
          <input type="checkbox" name="pinned" defaultChecked={initial?.pinned} className={checkboxClass} />
          Oben anheften
        </label>
        <Field label="Gilt bis (optional)" hint="Danach verschwindet der Aushang und wird gelöscht.">
          <input
            type="date"
            name="expiresOn"
            min={today}
            defaultValue={initial?.expiresOn ?? ""}
            className={inputClass}
          />
        </Field>
        {initial && (
          <label className="flex min-h-14 items-center gap-3 text-lg">
            <input type="checkbox" name="reannounce" className={checkboxClass} />
            <span>
              Alle erneut benachrichtigen
              <span className="block text-base text-muted">
                Der Aushang ist dann für alle wieder „neu“. Für kleine Korrekturen nicht nötig.
              </span>
            </span>
          </label>
        )}
      </fieldset>
      <Button type="submit" busy={pending} disabled={preparing}>
        {queued && message?.tone === "info"
          ? "Wartet auf Netz …"
          : uploading
            ? "Wird gesendet …"
            : saving
              ? "Wird gespeichert …"
              : submitLabel}
      </Button>
      {shown && <Notice tone={shown.tone}>{shown.text}</Notice>}
    </form>
  );
}
