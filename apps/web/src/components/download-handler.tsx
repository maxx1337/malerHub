"use client";
import { Share } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DialogSheet } from "@/components/dialog-sheet";
import { Button, Notice } from "@/components/ui";
import { DOWNLOAD_EVENT, downloadFile, isIosHomeScreen } from "@/lib/download";

type State = { step: "loading" } | { step: "ready"; file: File } | { step: "error" } | null;

const fileNameOf = (response: Response) =>
  /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "datei.pdf";

/** Teilen-Menü öffnen. `false`: Der Browser verlangt dafür ein neues Antippen. */
async function share(file: File) {
  try {
    await navigator.share({ files: [file] });
    return true;
  } catch (error) {
    // Menü ohne Auswahl geschlossen: auch erledigt.
    return error instanceof DOMException && error.name === "AbortError";
  }
}

/**
 * Downloads (`<a download>` und `downloadFile`) in der iPhone-App: Datei im Hintergrund holen und im
 * Teilen-Menü anbieten (sichern, senden, ansehen), die App bleibt dabei offen. Überall sonst greift
 * der normale Download des Browsers.
 */
export function DownloadHandler() {
  const [state, setState] = useState<State>(null);
  /** Neuer Download oder Abbrechen: ältere Antworten verwerfen. */
  const run = useRef(0);

  useEffect(() => {
    const load = async (url: string) => {
      const id = ++run.current;
      setState({ step: "loading" });
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Download: ${response.status}`);
        const blob = await response.blob();
        if (id !== run.current) return;
        const name = fileNameOf(response);
        // Nicht jeder Dateityp lässt sich teilen (z. B. JSON), als Text geht er mit.
        const file = [blob.type, "text/plain"]
          .map((type) => new File([blob], name, { type }))
          .find((f) => navigator.canShare?.({ files: [f] }));
        if (!file) {
          setState(null);
          window.location.assign(url);
          return;
        }
        const done = await share(file);
        if (id === run.current) setState(done ? null : { step: "ready", file });
      } catch {
        if (id === run.current) setState({ step: "error" });
      }
    };
    const onDownload = (e: Event) => {
      load((e as CustomEvent<string>).detail);
    };
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[download]");
      if (!(link instanceof HTMLAnchorElement) || e.defaultPrevented || !isIosHomeScreen()) return;
      if (link.origin !== window.location.origin) return;
      e.preventDefault();
      downloadFile(link.href);
    };
    window.addEventListener(DOWNLOAD_EVENT, onDownload);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener(DOWNLOAD_EVENT, onDownload);
      document.removeEventListener("click", onClick);
    };
  }, []);

  const close = () => {
    run.current++;
    setState(null);
  };

  return (
    <DialogSheet open={state !== null} onOpenChange={(open) => !open && close()} title="Datei">
      {state?.step === "loading" && (
        <p role="status" className="text-lg">
          Datei wird erstellt …
        </p>
      )}
      {state?.step === "error" && (
        <Notice tone="error">Die Datei konnte nicht geladen werden. Bitte noch einmal versuchen.</Notice>
      )}
      {state?.step === "ready" && (
        <>
          <p className="text-lg wrap-anywhere">{state.file.name}</p>
          <Button onClick={async () => (await share(state.file)) && close()}>
            <Share aria-hidden="true" className="size-5" />
            Sichern oder teilen
          </Button>
        </>
      )}
      <Button variant="secondary" onClick={close}>
        Schließen
      </Button>
    </DialogSheet>
  );
}
