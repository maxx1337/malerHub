"use client";
import { operatorAuthClient } from "@malerhub/auth/client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function OperatorSignOut() {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        await operatorAuthClient.signOut();
        router.replace("/betreiber/anmelden");
        router.refresh();
      }}
    >
      Abmelden
    </Button>
  );
}
