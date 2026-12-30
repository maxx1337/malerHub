"use client";
import { BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { enablePush, pushSupport } from "@/lib/push/device";
import { type PushHint, pushHintFor, readPushHintAnswer, savePushHintAnswer } from "@/lib/push/hint";
import { DialogSheet } from "./dialog-sheet";
import { IconTile } from "./icon-tile";
import { Button, Notice } from "./ui";

type Result = "on" | "denied" | "failed" | null;

/**
 * Startseite: bietet beim ersten Öffnen Benachrichtigungen an, danach als Karte, bis sie eingeschaltet
 * oder ausgeblendet ist. Eigene Frage vor der Abfrage des Systems: Die geht nur nach einem Tipp, und ein
 * „Nicht erlauben“ dort lässt sich nur in den Einstellungen des Handys zurücknehmen (ADR 0017).
 */
export function PushPrompt({ ownerId, vapidPublicKey }: { ownerId: string; vapidPublicKey?: string }) {
  const [hint, setHint] = useState<PushHint>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);

  useEffect(() => {
    // Ohne Netz ließe sich das Abo nicht speichern: beim nächsten Öffnen fragen.
    if (!vapidPublicKey || !navigator.onLine) return;
    let stopped = false;
    pushSupport(vapidPublicKey)
      .then((support) => {
        const askable = support.state === "ready" && !support.subscription;
        if (!stopped) setHint(pushHintFor(askable, readPushHintAnswer(ownerId)));
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [ownerId, vapidPublicKey]);

  function answer(value: "later" | "hidden") {
    savePushHintAnswer(ownerId, value);
    setResult(null);
    setHint(pushHintFor(true, value));
  }

  async function enable() {
    if (!vapidPublicKey) return;
    setBusy(true);
    setResult(null);
    try {
      const outcome = await enablePush(vapidPublicKey);
      if (outcome === "dismissed") {
        answer("later");
        return;
      }
      if (outcome === "on") savePushHintAnswer(ownerId, null);
      setHint(null);
      setResult(outcome);
    } catch {
      setResult("failed");
    } finally {
      setBusy(false);
    }
  }

  const enableButton = (size: "default" | "compact") => (
    <Button size={size} onClick={enable} busy={busy}>
      Benachrichtigungen einschalten
    </Button>
  );
  const failed = result === "failed" && (
    <Notice tone="error">Das hat nicht geklappt. Bitte später noch einmal versuchen.</Notice>
  );

  return (
    <>
      {result === "on" && <Notice tone="success">Benachrichtigungen sind eingeschaltet.</Notice>}
      {result === "denied" && (
        <Notice tone="warning">
          Benachrichtigungen sind blockiert. Sie können sie in den Einstellungen des Browsers bzw. der App
          erlauben.
        </Notice>
      )}
      {hint === "card" && (
        <section
          aria-labelledby="push-hinweis"
          className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-card"
        >
          <div className="flex items-start gap-3">
            <IconTile icon={BellRing} tone="accent" />
            <div className="min-w-0">
              <h2 id="push-hinweis" className="text-xl font-bold">
                Benachrichtigungen sind aus
              </h2>
              <p className="text-muted">Neues sehen Sie nur, wenn Sie die App öffnen.</p>
            </div>
          </div>
          {failed}
          <div className="flex flex-col gap-3 md:flex-row md:[&>button]:w-auto">
            {enableButton("compact")}
            <Button size="compact" variant="secondary" onClick={() => answer("hidden")} busy={busy}>
              Ausblenden
            </Button>
          </div>
        </section>
      )}
      <DialogSheet
        open={hint === "dialog"}
        onOpenChange={(open) => {
          if (!open && !busy) answer("later");
        }}
        title="Sollen wir Ihnen Bescheid geben?"
        description="Sie bekommen auf diesem Gerät eine Benachrichtigung, wenn es etwas Neues für Sie gibt. Abends und am Wochenende bleibt es ruhig. Das können Sie unter „Mein Konto“ ändern."
      >
        {failed}
        {enableButton("default")}
        <Button variant="secondary" onClick={() => answer("later")} busy={busy}>
          Später
        </Button>
      </DialogSheet>
    </>
  );
}
