"use client";
import { operatorAuthClient } from "@malerhub/auth/client";
import { useEffect, useState } from "react";
import { Button, LinkButton, Notice } from "@/components/ui";
import { passkeyErrorMessage } from "@/lib/device";

type State =
  { step: "checking" } | { step: "invalid" } | { step: "ready"; displayName: string } | { step: "done" };

export function OperatorInviteSetup() {
  const [state, setState] = useState<State>({ step: "checking" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = window.location.hash.slice(1);
    // Token sofort aus Adresszeile und Verlauf entfernen.
    window.history.replaceState(null, "", window.location.pathname);
    if (!token || !window.PublicKeyCredential) {
      setState({ step: "invalid" });
      return;
    }
    (async () => {
      await operatorAuthClient.signOut().catch(() => {});
      const res = await fetch("/api/betreiber/auth/invite/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) return setState({ step: "invalid" });
      const data = (await res.json()) as { displayName: string };
      setState({ step: "ready", displayName: data.displayName });
    })().catch(() => setState({ step: "invalid" }));
  }, []);

  async function setup() {
    setBusy(true);
    setError(null);
    const { error: err } = await operatorAuthClient.passkey.addPasskey({ createSession: true });
    setBusy(false);
    if (err) return setError(passkeyErrorMessage(err));
    setState({ step: "done" });
  }

  if (state.step === "checking") return <p>Einladung wird geprüft …</p>;
  if (state.step === "invalid") {
    return (
      <Notice tone="error">
        Der Einladungslink ist ungültig oder abgelaufen. Neuen Link erzeugen: pnpm auth:operator --invite
      </Notice>
    );
  }
  if (state.step === "done") {
    return (
      <div className="flex flex-col gap-5">
        <Notice tone="success">Passkey eingerichtet, Sie sind angemeldet.</Notice>
        <LinkButton href="/betreiber">Zu den Betrieben</LinkButton>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <p className="text-xl">
        Hallo <strong>{state.displayName}</strong>!
      </p>
      <Button onClick={setup} disabled={busy}>
        {busy ? "Bitte bestätigen …" : "Passkey einrichten"}
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
