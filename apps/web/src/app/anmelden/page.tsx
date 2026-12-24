import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrandHeader } from "@/components/brand-mark";
import { Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { card } from "@/lib/card";
import { cn } from "@/lib/utils";
import { currentBrand } from "@/server/brand";
import { getCurrentUser } from "@/server/session";
import { MicrosoftLogin } from "./microsoft-login";
import { PasskeyLogin } from "./passkey-login";

export const metadata: Metadata = { title: "Anmelden" };

/** Fehlercodes aus der Microsoft-Rückleitung → verständlicher Text. */
const ERRORS: Record<string, string> = {
  "kein-zugang":
    "Ihr Microsoft-Konto ist hier keinem Zugang zugeordnet. Bitte im Büro melden – die E-Mail-Adresse muss übereinstimmen.",
  microsoft: "Die Anmeldung mit Microsoft hat nicht geklappt. Bitte noch einmal versuchen.",
  allgemein: "Die Anmeldung hat nicht geklappt. Bitte noch einmal versuchen.",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  if (await getCurrentUser()) redirect("/");
  const params = await searchParams;
  // `fehler` kommt aus unserer Microsoft-Rückleitung, `error` allgemein von Better Auth.
  const code = first(params.fehler) ?? (first(params.error) ? "allgemein" : undefined);
  const error = code ? (Object.hasOwn(ERRORS, code) ? ERRORS[code] : ERRORS.allgemein) : undefined;
  const tenantSlug = first(params.betrieb)?.slice(0, 100);

  return (
    <Page title="Anmelden" shell={false} header={<BrandHeader brand={await currentBrand()} />}>
      {error && <Notice tone="error">{error}</Notice>}
      <div className={cn(card, "flex flex-col gap-4 p-5")}>
        <p>
          Melden Sie sich mit Ihrem Handy an – mit Fingerabdruck, Gesicht oder Displaysperre. Ein Passwort
          gibt es nicht.
        </p>
        <PasskeyLogin />
      </div>
      <p className="text-base text-muted">
        Noch kein Zugang oder neues Handy? Bitte im Büro nach einem Einladungslink fragen.
      </p>
      <details className={cn(card, "p-4")} open={Boolean(tenantSlug)}>
        <summary className="min-h-12 cursor-pointer content-center text-lg font-semibold">
          Anmelden mit Microsoft-Konto
        </summary>
        <div className="mt-4">
          <MicrosoftLogin initialTenantSlug={tenantSlug} />
        </div>
      </details>
    </Page>
  );
}
