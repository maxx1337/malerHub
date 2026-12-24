"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { completePackageAction } from "@/app/unterweisungen/actions";
import { Button, LinkButton, Notice } from "@/components/ui";
import { PASSED_STATUSES, SCORM_MESSAGE } from "../scorm-bridge";
import { progressKey } from "./progress-memory";
import { useAction } from "./use-action";

interface PackageMessage {
  type: typeof SCORM_MESSAGE;
  status: string;
  saved: Record<string, string>;
}

const isPackageMessage = (data: unknown): data is PackageMessage =>
  typeof data === "object" && data !== null && "type" in data && data.type === SCORM_MESSAGE;

function readSaved(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? "{}";
  } catch {
    return "{}";
  }
}

/**
 * Lernpaket im abgeschotteten Rahmen. Zurück kommt nur der Lernstand; gemeldet wird einzig
 * „bestanden“. Der Zwischenstand bleibt in diesem Tab (`sessionStorage`) und geht nie an den Server.
 */
export function PackagePlayer({
  src,
  title,
  topicId,
  versionId,
  ownerId,
  preview = false,
}: {
  src: string;
  title: string;
  topicId: string;
  versionId: string;
  ownerId: string;
  /** Vorschau im Büro: nichts speichern. */
  preview?: boolean;
}) {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  // Erst im Browser setzen: der Rahmenname enthält den Zwischenstand aus diesem Tab.
  const [name, setName] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const [saved, setSaved] = useState(false);
  const reported = useRef(false);
  const { run, pending, error } = useAction();
  const key = progressKey(ownerId, versionId);

  useEffect(() => setName(preview ? "{}" : readSaved(key)), [key, preview]);

  const report = () =>
    run(
      () => completePackageAction({ topicId, versionId }),
      () => {
        setSaved(true);
        try {
          sessionStorage.removeItem(key);
        } catch {
          // Speicher gesperrt: dann gab es auch keinen Zwischenstand.
        }
        router.refresh();
      },
    );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `report` hängt nur an den Angaben unten
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow || !isPackageMessage(event.data)) {
        return;
      }
      const { status, saved: state } = event.data;
      if (PASSED_STATUSES.includes(status)) {
        setFinished(true);
        if (!preview && !reported.current) {
          reported.current = true;
          report();
        }
      } else if (!preview && !reported.current) {
        try {
          sessionStorage.setItem(key, JSON.stringify(state));
        } catch {
          // Voll oder gesperrt: beim nächsten Öffnen beginnt das Paket von vorn.
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [key, preview, topicId, versionId]);

  return (
    <div className="flex flex-col gap-4">
      {finished && preview && (
        <Notice tone="success">
          Das Paket meldet „abgeschlossen“. In der Vorschau wird nichts gespeichert.
        </Notice>
      )}
      {saved && (
        <Notice tone="success">
          <p className="mb-3 text-lg font-semibold">Geschafft. Das Lernpaket ist abgeschlossen.</p>
          <LinkButton href={`/unterweisungen/${topicId}`}>Weiter</LinkButton>
        </Notice>
      )}
      {finished && !saved && !preview && (
        <Notice tone={error ? "error" : "info"}>
          <p className="mb-3">{error ?? "Der Abschluss wird gespeichert …"}</p>
          {error && (
            <Button busy={pending} onClick={report}>
              Noch einmal speichern
            </Button>
          )}
        </Notice>
      )}
      <div className="aspect-4/3 max-h-[85svh] min-h-[60svh] w-full overflow-hidden rounded-xl border border-line bg-surface-2">
        {name !== null && (
          <iframe
            ref={frame}
            src={src}
            name={name}
            title={`Lernpaket: ${title}`}
            sandbox="allow-scripts"
            allow="autoplay"
            referrerPolicy="no-referrer"
            // Pakete sind für hellen Grund gestaltet, auch im Dunkelmodus.
            className="size-full scheme-light"
            style={{ background: "#fff" }}
          />
        )}
      </div>
    </div>
  );
}
