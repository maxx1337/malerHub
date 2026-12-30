"use client";
import { useEffect, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { enablePush, pushSupport } from "@/lib/push/device";
import { savePushHintAnswer } from "@/lib/push/hint";
import { unsubscribeThisDevice } from "@/lib/pwa";
import { isPushRegistered, sendTestPush } from "@/server/push-actions";

type State = "loading" | "not-configured" | "ios-install-first" | "unsupported" | "denied" | "off" | "on";

/**
 * Benachrichtigungen ein-/ausschalten. Die Erlaubnis wird erst nach einem Tipp auf den Knopf
 * abgefragt (nie automatisch). iPhone: nur als App vom Home-Bildschirm (ab iOS 16.4).
 */
export function PushSettings({ ownerId, vapidPublicKey }: { ownerId: string; vapidPublicKey?: string }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    detectState(vapidPublicKey).then(setState, () => setState("off"));
  }, [vapidPublicKey]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch {
      setMessage({ tone: "error", text: "Das hat nicht geklappt. Bitte später noch einmal versuchen." });
    } finally {
      setBusy(false);
    }
  }

  const enable = () =>
    run(async () => {
      if (!vapidPublicKey) return;
      const outcome = await enablePush(vapidPublicKey);
      if (outcome !== "on") {
        setState(outcome === "denied" ? "denied" : "off");
        return;
      }
      savePushHintAnswer(ownerId, null);
      setState("on");
      setMessage({ tone: "success", text: "Benachrichtigungen sind eingeschaltet." });
    });

  const disable = () =>
    run(async () => {
      await unsubscribeThisDevice();
      // Bewusst aus: auf der Startseite nicht gleich wieder fragen.
      savePushHintAnswer(ownerId, "hidden");
      setState("off");
    });

  const test = () =>
    run(async () => {
      const reached = await sendTestPush();
      setMessage(
        reached > 0
          ? { tone: "success", text: "Testnachricht gesendet. Sie sollte gleich erscheinen." }
          : { tone: "error", text: "Kein Gerät erreicht. Bitte aus- und wieder einschalten." },
      );
    });

  return (
    <div className="flex flex-col gap-3">
      <StateText state={state} />
      {state === "off" && (
        <Button onClick={enable} busy={busy}>
          Benachrichtigungen einschalten
        </Button>
      )}
      {state === "on" && (
        <>
          <Button onClick={test} busy={busy}>
            Testnachricht senden
          </Button>
          <Button variant="secondary" onClick={disable} busy={busy}>
            Benachrichtigungen ausschalten
          </Button>
        </>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}

async function detectState(vapidPublicKey: string | undefined): Promise<State> {
  const support = await pushSupport(vapidPublicKey);
  if (support.state !== "ready") return support.state;
  const { subscription } = support;
  return subscription && (await isPushRegistered(subscription.endpoint)) ? "on" : "off";
}

function StateText({ state }: { state: State }) {
  switch (state) {
    case "loading":
      return <p>Wird geprüft …</p>;
    case "not-configured":
      return <p>Benachrichtigungen sind für diesen Betrieb noch nicht eingerichtet.</p>;
    case "ios-install-first":
      return (
        <Notice>
          Auf dem iPhone gehen Benachrichtigungen nur, wenn MalerHub auf dem Home-Bildschirm liegt: In Safari
          unten auf Teilen tippen → „Zum Home-Bildschirm“. Dann MalerHub über das neue Symbol öffnen und hier
          einschalten.
        </Notice>
      );
    case "unsupported":
      return (
        <p>
          Dieser Browser kann keine Benachrichtigungen. Bitte Chrome (Android) oder Safari (iPhone) nutzen.
        </p>
      );
    case "denied":
      return (
        <Notice tone="error">
          Benachrichtigungen sind blockiert. Bitte in den Einstellungen des Browsers bzw. der App für MalerHub
          erlauben und die Seite neu laden.
        </Notice>
      );
    case "off":
      return <p>Bekommen Sie auf diesem Gerät eine Nachricht, wenn es etwas Neues für Sie gibt.</p>;
    case "on":
      return <p>Benachrichtigungen sind auf diesem Gerät eingeschaltet.</p>;
  }
}
