import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Notice, Page } from "@/components/ui";
import { getCurrentUser } from "@/server/session";
import { MicrosoftLogin } from "./microsoft-login";
import { PasskeyLogin } from "./passkey-login";

export const metadata: Metadata = { title: "Anmelden – MalerHub" };

/** Fehlercodes aus der Microsoft-Rückleitung → verständlicher Text. */
const ERRORS: Record<string, string> = {
  "kein-zugang":
    "Ihr Microsoft-Konto ist hier keinem Zugang zugeordnet. Bitte im Büro melden – die E-Mail-Adresse muss übereinstimmen.",
  microsoft: "Die Anmeldung mit Microsoft hat nicht geklappt. Bitte noch einmal versuchen.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  if (await getCurrentUser()) redirect("/");
  const params = await searchParams;
  const code = first(params.fehler) ?? (first(params.error) ? "microsoft" : undefined);
  const error = code ? (ERRORS[code] ?? ERRORS.microsoft) : undefined;
  const betrieb = first(params.betrieb)?.slice(0, 100);

  return (
    <Page title="Anmelden">
      {error && <Notice tone="error">{error}</Notice>}
      <p>
        Melden Sie sich mit Ihrem Handy an – mit Fingerabdruck, Gesicht oder Displaysperre. Ein Passwort gibt
        es nicht.
      </p>
      <PasskeyLogin />
      <p className="text-base text-neutral-700">
        Noch kein Zugang oder neues Handy? Bitte im Büro nach einem Einladungslink fragen.
      </p>
      <details className="rounded-xl border-2 border-neutral-200 p-4" open={Boolean(betrieb)}>
        <summary className="min-h-10 cursor-pointer text-lg font-semibold">
          Anmelden mit Microsoft-Konto
        </summary>
        <div className="mt-4">
          <MicrosoftLogin initialBetrieb={betrieb} />
        </div>
      </details>
    </Page>
  );
}
