import type { Metadata } from "next";
import { Page } from "@/components/ui";
import { getOperator } from "@/server/operator";
import { OperatorInviteSetup } from "./operator-invite-setup";

export const metadata: Metadata = { title: "Zugang einrichten – MalerHub Betreiber" };

export default async function OperatorInvite() {
  await getOperator(); // 404 außerhalb des Betreiber-Hosts
  return (
    <Page title="Betreiber-Zugang einrichten">
      <OperatorInviteSetup />
    </Page>
  );
}
