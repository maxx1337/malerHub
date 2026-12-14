"use client";
import { useEffect, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { detectPlatform } from "@/lib/device";
import { base64UrlToBytes } from "@/lib/push/subscription";
import { currentPushSubscription, isStandalone, swRegistration } from "@/lib/pwa";
import { deletePushSubscription, isPushRegistered, savePushSubscription, sendTestPush } from "./actions";

type State = "loading" | "not-configured" | "ios-install-first" | "unsupported" | "denied" | "off" | "on";

/**
 * Benachrichtigungen ein-/ausschalten. Die Erlaubnis wird erst nach einem Tipp auf den Knopf
 * abgefragt (nie automatisch). iPhone: nur als App vom Home-Bildschirm (ab iOS 16.4).
 */
export function PushSettings({ vapidPublicKey }: { vapidPublicKey?: string }) {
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
      if ((await Notification.requestPermission()) !== "granted") {
        setState("denied");
        return;
      }
      const reg = await swRegistration();
      if (!reg || !vapidPublicKey) throw new Error("Kein Service Worker");
      // Altes Abo (z. B. von einer früheren Anmeldung auf diesem Handy) ersetzen.
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(vapidPublicKey),
      });
      if (!(await savePushSubscription(sub.toJSON())).ok) {
        await sub.unsubscribe();
        throw new Error("Abo abgelehnt");
      }
      setState("on");
      setMessage({ tone: "success", text: "Benachrichtigungen sind eingeschaltet." });
    });

  const disable = () =>
    run(async () => {
      await unsubscribeThisDevice();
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
        <Button onClick={enable} disabled={busy}>
          Benachrichtigungen einschalten
        </Button>
      )}
      {state === "on" && (
        <>
          <Button onClick={test} disabled={busy}>
            Testnachricht senden
          </Button>
          <Button variant="secondary" onClick={disable} disabled={busy}>
            Benachrichtigungen ausschalten
          </Button>
        </>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </div>
  );
}

/** Abo dieses Geräts beim Server löschen und im Browser beenden (Ausschalten, Abmelden). */
export async function unsubscribeThisDevice(): Promise<void> {
  const sub = await currentPushSubscription();
  if (!sub) return;
  await deletePushSubscription(sub.endpoint);
  await sub.unsubscribe();
}

async function detectState(vapidPublicKey: string | undefined): Promise<State> {
  if (!vapidPublicKey) return "not-configured";
  const supported = "Notification" in window && "PushManager" in window && (await swRegistration());
  if (!supported) {
    return detectPlatform(navigator.userAgent) === "ios" && !isStandalone()
      ? "ios-install-first"
      : "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  const sub = await currentPushSubscription();
  return sub && Notification.permission === "granted" && (await isPushRegistered(sub.endpoint))
    ? "on"
    : "off";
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
      return <p>Bekommen Sie eine Nachricht aufs Handy, wenn es etwas Neues für Sie gibt.</p>;
    case "on":
      return <p>Benachrichtigungen sind auf diesem Handy eingeschaltet.</p>;
  }
}
