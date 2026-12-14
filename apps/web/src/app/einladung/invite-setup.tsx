"use client";
import { authClient } from "@malerhub/auth/client";
import { useEffect, useState } from "react";
import { Button, LinkButton, Notice } from "@/components/ui";
import { detectPlatform, type Platform, passkeyErrorMessage } from "@/lib/device";

type State =
  | { step: "checking" }
  | { step: "invalid"; message: string }
  | { step: "ready"; displayName: string }
  | { step: "done" };

const INVALID = "Der Einladungslink ist ungültig oder abgelaufen. Bitte im Büro einen neuen Link anfordern.";

export function InviteSetup() {
  const [state, setState] = useState<State>({ step: "checking" });
  const [platform, setPlatform] = useState<Platform>("other");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPlatform(detectPlatform(navigator.userAgent));
    const token = window.location.hash.slice(1);
    // Token sofort aus Adresszeile und Verlauf entfernen.
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setState({ step: "invalid", message: INVALID });
      return;
    }
    if (!window.PublicKeyCredential) {
      setState({
        step: "invalid",
        message:
          "Dieser Browser kann keine Passkeys. Bitte den Link in Chrome (Android) oder Safari (iPhone) öffnen.",
      });
      return;
    }
    (async () => {
      // Falls auf diesem Gerät noch jemand angemeldet ist: abmelden, sonst würde der Passkey dort landen.
      await authClient.signOut().catch(() => {});
      const res = await fetch("/api/auth/invite/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) {
        setState({ step: "invalid", message: INVALID });
        return;
      }
      const data = (await res.json()) as { displayName: string };
      setState({ step: "ready", displayName: data.displayName });
    })().catch(() => setState({ step: "invalid", message: INVALID }));
  }, []);

  async function setup() {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.passkey.addPasskey({
      authenticatorAttachment: "platform",
      createSession: true,
    });
    setBusy(false);
    if (err) {
      setError(passkeyErrorMessage(err));
      return;
    }
    setState({ step: "done" });
  }

  if (state.step === "checking") return <p>Einladung wird geprüft …</p>;
  if (state.step === "invalid") return <Notice tone="error">{state.message}</Notice>;

  if (state.step === "done") {
    return (
      <div className="flex flex-col gap-5">
        <Notice tone="success">Fertig! Ihr Zugang ist eingerichtet und Sie sind angemeldet.</Notice>
        <InstallHint platform={platform} />
        <LinkButton href="/">Zur App</LinkButton>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-xl">
        Hallo <strong>{state.displayName}</strong>!
      </p>
      <p>Richten Sie jetzt Ihren Zugang ein. Das dauert nur einen Moment, ein Passwort brauchen Sie nicht.</p>
      <PlatformHint platform={platform} />
      <Button onClick={setup} disabled={busy}>
        {busy ? "Bitte am Handy bestätigen …" : "Zugang einrichten"}
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
      <p className="text-base text-neutral-700">
        Klappt es nicht? Öffnen Sie den Link im normalen Browser (in WhatsApp: ⋮ bzw. Teilen → „Im Browser
        öffnen“).
      </p>
    </div>
  );
}

function PlatformHint({ platform }: { platform: Platform }) {
  if (platform === "ios") {
    return (
      <Notice>
        Ihr iPhone fragt gleich nach <strong>Face ID oder Touch ID</strong>. Der Zugang wird im
        iCloud-Schlüsselbund gespeichert. Falls eine Meldung kommt: unter Einstellungen → Passwörter den
        Schlüsselbund einschalten.
      </Notice>
    );
  }
  if (platform === "android") {
    return (
      <Notice>
        Ihr Handy fragt gleich nach <strong>Fingerabdruck, Gesicht oder Displaysperre</strong>. Der Zugang
        wird im Google-Passwortmanager gespeichert. Eine Displaysperre muss eingerichtet sein.
      </Notice>
    );
  }
  return <Notice>Ihr Gerät fragt gleich nach Fingerabdruck, Gesicht oder PIN.</Notice>;
}

function InstallHint({ platform }: { platform: Platform }) {
  if (platform === "ios") {
    return (
      <Notice>
        <strong>Tipp:</strong> In Safari unten auf Teilen tippen → „Zum Home-Bildschirm“. Dann haben Sie
        MalerHub wie eine App auf dem iPhone.
      </Notice>
    );
  }
  if (platform === "android") {
    return (
      <Notice>
        <strong>Tipp:</strong> In Chrome oben rechts auf ⋮ tippen → „Zum Startbildschirm hinzufügen“. Dann
        haben Sie MalerHub wie eine App auf dem Handy.
      </Notice>
    );
  }
  return null;
}
