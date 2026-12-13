"use client";
import { authClient } from "@malerhub/auth/client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function SignOutButton() {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        await authClient.signOut();
        router.replace("/anmelden");
        router.refresh();
      }}
    >
      Abmelden
    </Button>
  );
}
