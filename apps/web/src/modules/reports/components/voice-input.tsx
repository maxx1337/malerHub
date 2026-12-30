"use client";
import {
  AudioLines,
  Check,
  CircleAlert,
  Hourglass,
  type LucideIcon,
  Mic,
  Plus,
  RefreshCw,
  ShieldCheck,
  Square,
  Timer,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui";
import { MAX_TEXT_LENGTH } from "../domain";
import { appendTranscript, excessLength } from "../voice-text";

const URL_PATH = "/api/meldungen/sprache";
const MAX_SECONDS = 120;
const CONSENT_KEY = "malerhub-spracheingabe";
const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

type State =
  | { name: "idle" | "consent" | "recording" | "inserted" | "nothing" | "blocked" | "no-microphone" }
  | { name: "transcribing"; limit: boolean }
  | { name: "failed"; message: string }
  | { name: "pending"; text: string };

/** Solange eine Aufnahme läuft oder noch nicht im Feld steht, wird die Meldung nicht abgeschickt. */
const BLOCKING: State["name"][] = ["consent", "recording", "transcribing", "failed", "pending"];

const subscribeOnline = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};

/** Ob das Gerät aufnehmen kann; auf dem Server und beim ersten Rendern unbekannt (`false`). */
export function useCanRecord(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia),
    () => false,
  );
}

function consentGiven(): boolean {
  try {
    return localStorage.getItem(CONSENT_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberConsent() {
  try {
    localStorage.setItem(CONSENT_KEY, "1");
  } catch {
    // Ohne Speicher kommt der Hinweis beim nächsten Mal wieder.
  }
}

function StatusBox({
  icon: Icon,
  children,
  error = false,
}: {
  icon: LucideIcon;
  children: React.ReactNode;
  error?: boolean;
}) {
  return (
    <div
      className={
        error
          ? "flex items-start gap-2 font-semibold text-danger"
          : "flex items-center gap-2 rounded-xl bg-accent-subtle p-3 font-semibold text-accent"
      }
    >
      <Icon aria-hidden="true" className="size-6 shrink-0" />
      {children}
    </div>
  );
}

/**
 * Spracheingabe zum Textfeld der Meldung (ADR 0042): aufnehmen, vom Server umwandeln lassen, anhängen.
 * Die Aufnahme bleibt nur im Speicher der Seite. `onBlocking` sperrt so lange das Abschicken.
 */
export function VoiceInput({
  text,
  onText,
  onBlocking,
}: {
  text: string;
  onText: (next: string) => void;
  onBlocking: (blocking: boolean) => void;
}) {
  const [state, setState] = useState<State>({ name: "idle" });
  const [seconds, setSeconds] = useState(0);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const textRef = useRef(text);
  textRef.current = text;
  const recorder = useRef<MediaRecorder | null>(null);
  const audio = useRef<Blob | null>(null);
  const request = useRef<AbortController | null>(null);
  // Zählt hoch bei Abbrechen und Verlassen: späte Ergebnisse (Mikrofon, Aufnahme, Antwort) verfallen.
  const run = useRef(0);
  const starting = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);

  const blocking = BLOCKING.includes(state.name);
  useEffect(() => onBlocking(blocking), [blocking, onBlocking]);

  // Nach einem Tipp steht der Fokus auf dem nächsten Knopf, sonst ginge er mit dem alten verloren.
  // biome-ignore lint/correctness/useExhaustiveDependencies: bei jedem Zustandswechsel
  useEffect(() => {
    if (!moveFocus.current) return;
    box.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
  }, [state.name]);

  const stopDevices = useCallback(() => {
    const active = recorder.current;
    recorder.current = null;
    if (!active) return;
    active.onstop = null;
    if (active.state !== "inactive") active.stop();
    for (const track of active.stream.getTracks()) track.stop();
  }, []);

  const discard = useCallback(() => {
    run.current++;
    starting.current = false;
    request.current?.abort();
    stopDevices();
    audio.current = null;
  }, [stopDevices]);

  useEffect(() => discard, [discard]);

  function insert(addition: string) {
    if (excessLength(textRef.current, addition, MAX_TEXT_LENGTH) > 0) {
      setState({ name: "pending", text: addition });
      return;
    }
    onText(appendTranscript(textRef.current, addition));
    setState({ name: "inserted" });
  }

  async function send(limit = false) {
    const recording = audio.current;
    if (!recording) return setState({ name: "idle" });
    const current = ++run.current;
    request.current = new AbortController();
    setState({ name: "transcribing", limit });
    let message = "Text konnte nicht erstellt werden.";
    try {
      const response = await fetch(URL_PATH, {
        method: "POST",
        headers: { "Content-Type": recording.type },
        body: recording,
        signal: request.current.signal,
      });
      if (response.ok) {
        const { text: transcript } = (await response.json()) as { text: string };
        if (current !== run.current) return;
        audio.current = null;
        if (!transcript) return setState({ name: "nothing" });
        return insert(transcript);
      }
      if (response.status === 401) message = "Bitte melden Sie sich neu an.";
      if (response.status === 429) message = "Zu viele Aufnahmen. Bitte kurz warten.";
    } catch {
      // Netzfehler oder abgebrochen: unten entschieden.
    }
    if (current === run.current) setState({ name: "failed", message });
  }

  async function record() {
    if (starting.current) return;
    starting.current = true;
    const current = ++run.current;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (current !== run.current) return;
      starting.current = false;
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      setState({ name: denied ? "blocked" : "no-microphone" });
      return;
    }
    if (current !== run.current) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    starting.current = false;
    rememberConsent();
    const mimeType = RECORDING_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const next = new MediaRecorder(stream, {
      audioBitsPerSecond: 32_000,
      ...(mimeType ? { mimeType } : {}),
    });
    const chunks: Blob[] = [];
    const started = Date.now();
    next.ondataavailable = (event) => chunks.push(event.data);
    next.onstop = () => {
      const limit = Date.now() - started >= MAX_SECONDS * 1000;
      audio.current = new Blob(chunks, { type: next.mimeType.split(";")[0] });
      stopDevices();
      void send(limit);
    };
    recorder.current = next;
    setSeconds(0);
    setState({ name: "recording" });
    next.start();
  }

  function finish() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  // Uhr und Höchstdauer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `finish` liest nur Refs
  useEffect(() => {
    if (state.name !== "recording") return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(Math.min(elapsed, MAX_SECONDS));
      if (elapsed >= MAX_SECONDS) finish();
    }, 250);
    return () => window.clearInterval(timer);
  }, [state.name]);

  const act = (action: () => void) => () => {
    moveFocus.current = true;
    action();
  };
  const cancel = () => {
    discard();
    setState({ name: "idle" });
  };

  const full = text.length >= MAX_TEXT_LENGTH;
  const resting = ["idle", "inserted", "nothing", "blocked", "no-microphone"].includes(state.name);
  const speak = (
    <Button
      variant="tonal"
      className="border-accent"
      disabled={!online || full}
      onClick={act(() =>
        consentGiven() && state.name !== "blocked" ? void record() : setState({ name: "consent" }),
      )}
    >
      <Mic aria-hidden="true" className="size-5" />
      Sprechen
    </Button>
  );
  const cancelButton = (
    <Button variant="secondary" onClick={act(cancel)}>
      <X aria-hidden="true" className="size-5" />
      Abbrechen
    </Button>
  );
  const pair = (main: React.ReactNode) => (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
      {main}
      {cancelButton}
    </div>
  );
  const excess = state.name === "pending" ? excessLength(text, state.text, MAX_TEXT_LENGTH) : 0;

  let content: React.ReactNode;
  if (state.name === "consent") {
    content = (
      <>
        <StatusBox icon={ShieldCheck}>Beim ersten Mal braucht die App Zugriff auf das Mikrofon.</StatusBox>
        <p>Die Aufnahme wird in Text umgewandelt und nicht gespeichert. Bitte keine Namen nennen.</p>
        {pair(
          <Button onClick={act(() => void record())}>
            <Mic aria-hidden="true" className="size-5" />
            Erlauben
          </Button>,
        )}
      </>
    );
  } else if (state.name === "recording") {
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    content = (
      <>
        <StatusBox icon={AudioLines}>
          Ich höre zu …
          <span role="timer" aria-live="off" className="ml-auto tabular-nums">
            {clock}
          </span>
        </StatusBox>
        <progress
          aria-label="Aufnahmedauer"
          max={MAX_SECONDS}
          value={seconds}
          className="h-2 w-full accent-accent"
        />
        {pair(
          <Button onClick={act(finish)}>
            <Square aria-hidden="true" className="size-5" />
            Fertig
          </Button>,
        )}
        <p className="text-base text-muted">Höchstens 2 Minuten.</p>
      </>
    );
  } else if (state.name === "transcribing") {
    content = (
      <>
        <StatusBox icon={state.limit ? Timer : Hourglass}>
          {state.limit ? "2 Minuten erreicht. " : ""}Text wird erstellt …
        </StatusBox>
        {cancelButton}
      </>
    );
  } else if (state.name === "failed") {
    content = (
      <>
        <StatusBox icon={CircleAlert} error>
          {state.message}
        </StatusBox>
        <p>Die Aufnahme bleibt verfügbar, solange Sie auf dieser Seite bleiben.</p>
        {pair(
          <Button disabled={!online} onClick={act(() => void send())}>
            <RefreshCw aria-hidden="true" className="size-5" />
            Erneut senden
          </Button>,
        )}
      </>
    );
  } else if (state.name === "pending") {
    content = (
      <>
        <StatusBox icon={CircleAlert} error>
          {excess > 0
            ? `Das Feld ist voll. Bitte noch ${excess} Zeichen entfernen.`
            : "Der Text passt jetzt ins Feld."}
        </StatusBox>
        <p className="break-words">{state.text}</p>
        {pair(
          <Button disabled={excess > 0} onClick={act(() => insert(state.text))}>
            <Plus aria-hidden="true" className="size-5" />
            Anhängen
          </Button>,
        )}
      </>
    );
  } else if (full) {
    content = (
      <StatusBox icon={CircleAlert} error>
        Das Feld ist voll. Bitte kürzen.
      </StatusBox>
    );
  } else {
    content = (
      <>
        {!online && <StatusBox icon={WifiOff}>Sprechen geht nur mit Netz.</StatusBox>}
        {online && state.name === "inserted" && (
          <StatusBox icon={Check}>Text eingefügt. Sie können ihn jetzt ändern.</StatusBox>
        )}
        {online && state.name === "nothing" && (
          <StatusBox icon={CircleAlert} error>
            Nichts gehört. Bitte noch einmal.
          </StatusBox>
        )}
        {online && state.name === "blocked" && (
          <StatusBox icon={CircleAlert} error>
            Das Mikrofon ist gesperrt. Bitte in den Einstellungen erlauben.
          </StatusBox>
        )}
        {online && state.name === "no-microphone" && (
          <StatusBox icon={CircleAlert} error>
            Kein Mikrofon gefunden. Bitte tippen.
          </StatusBox>
        )}
        {resting && speak}
      </>
    );
  }

  return (
    <div ref={box} aria-live="polite" className="flex flex-col gap-2">
      {content}
    </div>
  );
}
