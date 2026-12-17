"use client";
import { useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { signOutOtherDevicesAction } from "./actions";

/** Z. B. Handy verloren oder neues Handy: alle anderen Anmeldungen beenden. */
export function SignOutOthers({ others }: { others: number }) {
  const [done, setDone] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  if (done !== null) {
    return (
      <Notice tone="success">
        {done === 1 ? "1 andere Anmeldung beendet." : `${done} andere Anmeldungen beendet.`}
      </Notice>
    );
  }
  if (others === 0) return null;
  return (
    <Button
      variant="secondary"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          setDone((await signOutOtherDevicesAction()).removed);
        })
      }
    >
      Auf allen anderen Geräten abmelden
    </Button>
  );
}
