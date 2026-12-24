"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signAction } from "@/app/unterweisungen/actions";
import { Button, Notice } from "@/components/ui";
import type { SignatureInput } from "../domain";
import { useAction } from "./use-action";

/** Feste Bildgröße: unabhängig von Handy und Drehung, reicht für den Druck. */
const WIDTH = 800;
const HEIGHT = 300;

/**
 * Unterschrift mit dem Finger, gespeichert nur als fertiges Bild (keine Druck- oder Zeitdaten). Wer
 * nicht zeichnen kann oder mag, bestätigt per Knopf (WCAG 2.5.7, 2.1.1).
 */
export function SignatureForm({ topicId }: { topicId: string }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [drawn, setDrawn] = useState(false);
  const { run, pending, error } = useAction();

  // biome-ignore lint/correctness/useExhaustiveDependencies: einmal weiß füllen, danach nur auf Wunsch
  useEffect(() => clear(), []);

  function clear() {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    c.fillStyle = "#fff";
    c.fillRect(0, 0, WIDTH, HEIGHT);
    // Farbe der Tinte im Bild, nicht der Oberfläche: auf Papier und im Dunkelmodus gleich.
    c.strokeStyle = "#111";
    c.lineWidth = 5;
    c.lineCap = "round";
    c.lineJoin = "round";
    setDrawn(false);
  }

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * WIDTH,
      y: ((e.clientY - box.top) / box.height) * HEIGHT,
    };
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const from = last.current;
    const c = canvas.current?.getContext("2d");
    if (!from || !c) return;
    const to = point(e);
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.lineTo(to.x, to.y);
    c.stroke();
    last.current = to;
    if (!drawn && Math.hypot(to.x - from.x, to.y - from.y) > 1) setDrawn(true);
  }

  const sign = (signature: SignatureInput) =>
    run(
      () => signAction(topicId, signature),
      () => router.refresh(),
    );

  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg">
        Ich wurde zu diesem Thema unterwiesen, habe den Inhalt verstanden und konnte Fragen stellen.
      </p>
      <div className="flex flex-col gap-1">
        <p className="font-semibold">Mit dem Finger in das Feld unterschreiben</p>
        <canvas
          ref={canvas}
          width={WIDTH}
          height={HEIGHT}
          role="img"
          aria-label="Feld für die Unterschrift. Ohne Zeichnen geht es mit dem Knopf „Ohne Zeichnen bestätigen“."
          className="aspect-8/3 w-full touch-none rounded-xl border border-line-strong"
          onPointerDown={(e) => {
            if (pending || !e.isPrimary) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            last.current = point(e);
          }}
          onPointerMove={move}
          onPointerUp={() => {
            last.current = null;
          }}
          onPointerCancel={() => {
            last.current = null;
          }}
        />
      </div>
      <Button
        busy={pending}
        disabled={!drawn}
        onClick={() => {
          const url = canvas.current?.toDataURL("image/png") ?? "";
          sign({ kind: "drawn", png: url.slice(url.indexOf(",") + 1) });
        }}
      >
        {pending ? "Wird gespeichert …" : "Unterschreiben"}
      </Button>
      {drawn && !pending && (
        <Button variant="secondary" onClick={clear}>
          Noch einmal zeichnen
        </Button>
      )}
      {!drawn && (
        <Button variant="secondary" busy={pending} onClick={() => sign({ kind: "confirmed" })}>
          Ohne Zeichnen bestätigen
        </Button>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
