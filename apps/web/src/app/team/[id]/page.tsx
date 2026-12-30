import { can } from "@malerhub/auth";
import { GRANTABLE_ROLES } from "@malerhub/db";
import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContainerQuery } from "@/components/list-detail";
import { NoAccess, Page } from "@/components/page";
import { LinkButton } from "@/components/ui";
import { requireUser } from "@/server/session";
import { MemberRow } from "../member-row";
import { loadMemberRows } from "../member-rows";

export const metadata: Metadata = { title: "Person" };

/** Eine Person: Rolle, Zugang und WinWorker-Zuordnung mit denselben Aktionen wie in der Teamliste. */
export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await requireUser();
  if (!can(ctx, "users.view")) return <NoAccess title="Person" />;
  const { id } = await params;
  const member = (await loadMemberRows(ctx)).rows.find((m) => m.id === id);
  if (!member) notFound();
  // Admin und Büro haben alle Rechte, Gesperrte keine: dort gibt es nichts freizuschalten.
  const hasRightsPage =
    can(ctx, "permissions.manage") &&
    !member.disabled &&
    (GRANTABLE_ROLES as readonly string[]).includes(member.roleKey);

  return (
    <Page
      title={member.displayName}
      subtitle={member.roleLabel}
      back={{ href: "/team", label: "Team", remember: true }}
      action={
        hasRightsPage && (
          <LinkButton
            href={`/verwaltung/rechte?person=${member.id}`}
            variant="secondary"
            className="md:w-auto"
          >
            <KeyRound aria-hidden="true" className="size-6 shrink-0" />
            Rechte ansehen
          </LinkButton>
        )
      }
    >
      <ContainerQuery>
        <ul aria-label="Person und Zugang">
          <MemberRow
            member={member}
            index={0}
            columns={member.employee ? "withEmployee" : "accessOnly"}
            height="readOnly"
          />
        </ul>
      </ContainerQuery>
    </Page>
  );
}
