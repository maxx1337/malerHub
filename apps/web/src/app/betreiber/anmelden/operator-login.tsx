"use client";
import { operatorAuthClient } from "@malerhub/auth/client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { passkeyErrorMessage } from "@/lib/device";

export function OperatorLogin() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    setBusy(true);
    setError(null);
    const { error: err } = await operatorAuthClient.signIn.passkey();
    setBusy(false);
    if (err) {
      setError(passkeyErrorMessage(err));
      return;
    }
    router.replace("/betreiber");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <Button onClick={signIn} disabled={busy}>
        {busy ? "Bitte bestätigen …" : "Mit Passkey anmelden"}
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
