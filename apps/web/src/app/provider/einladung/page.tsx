import type { Metadata } from "next";
import { Page } from "@/components/page";
import { getOperator } from "@/server/operator";
import { OperatorInviteSetup } from "./operator-invite-setup";

export const metadata: Metadata = { title: "Zugang einrichten" };

export default async function OperatorInvite() {
  await getOperator(); // 404 außerhalb des Provider-Hosts
  return (
    <Page title="Provider-Zugang einrichten" shell={false}>
      <OperatorInviteSetup />
    </Page>
  );
}
