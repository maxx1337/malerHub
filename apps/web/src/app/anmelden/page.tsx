import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Page } from "@/components/ui";
import { getCurrentUser } from "@/server/session";
import { PasskeyLogin } from "./passkey-login";

export const metadata: Metadata = { title: "Anmelden – MalerHub" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <Page title="Anmelden">
      <p>
        Melden Sie sich mit Ihrem Handy an – mit Fingerabdruck, Gesicht oder Displaysperre. Ein Passwort gibt
        es nicht.
      </p>
      <PasskeyLogin />
      <p className="text-base text-neutral-700">
        Noch kein Zugang oder neues Handy? Bitte im Büro nach einem Einladungslink fragen.
      </p>
    </Page>
  );
}
