"use client";
import { ExternalLink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Button, LinkButton, Notice } from "@/components/ui";
import { actionLink } from "@/lib/card";
import { cn } from "@/lib/utils";
import { MAX_PACKAGE_BYTES, PACKAGE_PART_BYTES, PACKAGE_UPLOAD_PATH, packageParts } from "../domain";
import { FREE_PACKAGES_PROVIDER, type FreePackage } from "../free-packages";
import { PackageLink } from "./package-links";
import { OFFLINE_MESSAGE } from "./use-action";

class UploadError extends Error {}

const FALLBACK: Record<number, string> = {
  401: "Sie sind nicht mehr angemeldet. Bitte neu anmelden.",
  403: "Dafür haben Sie keine Berechtigung.",
  404: "Dieser Upload läuft nicht mehr. Bitte noch einmal.",
};

async function send(url: string, init: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (res.ok) return res;
  const body: { message?: string } | null = await res.json().catch(() => null);
  throw new UploadError(
    body?.message ?? FALLBACK[res.status] ?? "Das Hochladen hat nicht geklappt. Bitte noch einmal.",
  );
}

/** Lernpaket (SCORM 1.2) in Teilen hochladen. Wer die Seite verlässt, bricht ab; der Rest wird gelöscht. */
export function PackageUpload({
  topicId,
  current,
  freePackages,
  onAttached,
}: {
  topicId: string;
  current: { title: string } | null;
  freePackages: FreePackage[];
  /** Neuer Stand des Entwurfs, zu dem das Paket jetzt gehört. */
  onAttached: (revision: number) => void;
}) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  /** Anteil 0–100, `null` = kein Upload. 100 heißt: Server prüft und packt aus. */
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function upload(file: File) {
    setError(null);
    if (file.size > MAX_PACKAGE_BYTES) {
      setError("Das Paket ist zu groß. Erlaubt sind höchstens 150 MB.");
      return;
    }
    if (file.size === 0) {
      setError("Die Datei ist leer.");
      return;
    }
    abort.current = new AbortController();
    const { signal } = abort.current;
    setProgress(0);
    try {
      const json = { "Content-Type": "application/json" };
      const begun = await send(PACKAGE_UPLOAD_PATH, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ topicId, byteSize: file.size }),
        signal,
      });
      const { id: packageId }: { id: string } = await begun.json();
      const url = `${PACKAGE_UPLOAD_PATH}/${packageId}`;
      const parts = packageParts(file.size);
      for (let part = 0; part < parts; part++) {
        const body = file.slice(part * PACKAGE_PART_BYTES, (part + 1) * PACKAGE_PART_BYTES);
        await send(`${url}?teil=${part}`, { method: "PUT", body, signal });
        setProgress(Math.round(((part + 1) / parts) * 100));
      }
      const attached = await send(url, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ topicId }),
        signal,
      });
      const { revision }: { revision: number } = await attached.json();
      onAttached(revision);
      router.refresh();
    } catch (e) {
      if (signal.aborted) return;
      setError(e instanceof UploadError ? e.message : OFFLINE_MESSAGE);
    } finally {
      if (input.current) input.current.value = "";
      if (!signal.aborted) setProgress(null);
    }
  }

  const busy = progress !== null;
  return (
    <div className="flex flex-col gap-3">
      <p className="font-semibold" id={`${id}-titel`}>
        Lernpaket
      </p>
      {current && !busy && (
        <Notice tone="success">
          <p className="text-lg font-semibold wrap-anywhere">{current.title}</p>
          <p>Das Paket ist hochgeladen und geprüft.</p>
        </Notice>
      )}
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        aria-labelledby={`${id}-titel`}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      {busy ? (
        <div className="flex flex-col gap-2" role="status">
          <span className="text-lg">
            {progress < 100 ? `Wird hochgeladen: ${progress} %` : "Wird geprüft und ausgepackt …"}
          </span>
          <progress max={100} value={progress} aria-label="Hochladen" className="h-3 w-full accent-accent" />
          {/* Beim Auspacken ist alles auf dem Server: Abbrechen hielte nichts mehr auf. */}
          {progress < 100 && (
            <Button
              variant="secondary"
              onClick={() => {
                abort.current?.abort();
                setProgress(null);
              }}
            >
              Abbrechen
            </Button>
          )}
        </div>
      ) : (
        <>
          <Button variant="secondary" onClick={() => input.current?.click()}>
            {current ? "Anderes Paket hochladen" : "Lernpaket auswählen"}
          </Button>
          {current && (
            <LinkButton variant="secondary" href={`/unterweisungen/themen/${topicId}/vorschau`}>
              Lernpaket ansehen
            </LinkButton>
          )}
        </>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <p className="text-base text-muted">
        ZIP-Datei im Format SCORM 1.2, höchstens 150 MB. Bitte nur Pakete verwenden, die Ihr Betrieb nutzen
        darf.
      </p>
      <div className="flex flex-col">
        <p className="text-base">
          {freePackages.length > 0
            ? `Kostenlos bei der ${FREE_PACKAGES_PROVIDER}, dort herunterladen und hier hochladen:`
            : "Kein Paket zur Hand?"}
        </p>
        {freePackages.map((item) => (
          <PackageLink key={item.url} item={item} />
        ))}
        {/* Neues Fenster: Der Entwurf hier hat vielleicht ungespeicherte Änderungen. */}
        <a
          href="/unterweisungen/themen/standard#lernpakete"
          target="_blank"
          rel="noopener"
          className={cn(actionLink, "gap-2")}
        >
          <span>Alle kostenlosen Lernpakete und Bedingungen</span>
          <ExternalLink aria-label="öffnet in neuem Fenster" className="size-5 shrink-0" />
        </a>
      </div>
    </div>
  );
}
