import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Page } from "@/components/page";
import { getOperator } from "@/server/operator";
import { OperatorLogin } from "./operator-login";

export const metadata: Metadata = { title: "Anmelden – MalerHub Betreiber" };

export default async function OperatorSignIn() {
  if (await getOperator()) redirect("/betreiber");
  return (
    <Page title="Betreiber-Anmeldung" shell={false}>
      <p>Nur für den Betreiber von MalerHub. Anmeldung mit Passkey.</p>
      <OperatorLogin />
    </Page>
  );
}
