import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Page } from "@/components/page";
import { getOperator } from "@/server/operator";
import { OperatorLogin } from "./operator-login";

export const metadata: Metadata = { title: "Anmelden" };

export default async function OperatorSignIn() {
  if (await getOperator()) redirect("/provider");
  return (
    <Page title="Provider-Anmeldung" shell={false}>
      <p>Nur für den Provider von MalerHub. Anmeldung mit Passkey.</p>
      <OperatorLogin />
    </Page>
  );
}
