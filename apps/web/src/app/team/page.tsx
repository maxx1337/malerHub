import { assignableRoles, can } from "@malerhub/auth";
import type { Metadata } from "next";
import { ContainerQuery } from "@/components/list-detail";
import { NoAccess, Page } from "@/components/page";
import { EmptyState } from "@/components/ui";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { listEmployeeLinks } from "@/server/employee-links";
import { requireUser } from "@/server/session";
import { listTeam } from "@/server/team";
import { AddPersonButton } from "./add-person-button";
import { ADD_PERSON_SECTION_ID } from "./create-user-fields";
import { CreateUserForm } from "./create-user-form";
import { listGap, listSurface, rowColumns } from "./list-layout";
import { MemberRow, type MemberRowData } from "./member-row";

export const metadata: Metadata = { title: "Team – MalerHub" };

export default async function TeamPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "users.view")) return <NoAccess title="Team" />;
  // Wer einladen darf, sieht auch, ob ein Zugang besteht.
  const seesLogins = can(ctx, "invitations.create");

  const { members, roles: roleList } = await listTeam(db(), ctx);
  const allowedRoles = assignableRoles(ctx);
  const isAllowed = (roleKey: string) => allowedRoles.includes(roleKey as (typeof allowedRoles)[number]);
  const assignable = roleList.filter((r) => isAllowed(r.key));
  const mayManage = can(ctx, "users.manage");
  const mayDelete = can(ctx, "users.delete");
  // Zuordnung zu WinWorker-Mitarbeitenden (Admin, Büro); nur sinnvoll, wenn der Sync Mitarbeitende geliefert hat.
  const links = mayManage ? await listEmployeeLinks(db(), ctx, members) : null;
  const employeeOf = (userId: string) =>
    links?.options.find((o) => o.externalId === links.linkByUser[userId]);

  const rows = members.map((m): MemberRowData => {
    const disabled = m.status !== "active";
    const allowed = isAllowed(m.roleKey);
    return {
      id: m.id,
      displayName: m.displayName,
      roleKey: m.roleKey,
      roleLabel: m.roleLabel,
      disabled,
      hasLogin: seesLogins ? m.hasLogin : null,
      mayInvite: seesLogins && !disabled && allowed,
      manage: mayManage && m.id !== ctx.userId && allowed ? { roles: assignable, mayDelete } : null,
      employee:
        links && links.options.length > 0 && allowed
          ? {
              linkedLabel: employeeOf(m.id)?.label ?? null,
              currentId: links.linkByUser[m.id] ?? null,
              suggestedId: links.suggestions[m.id] ?? null,
              choices: links.options.map((o) => ({
                externalId: o.externalId,
                label: o.label,
                taken: o.linkedUserId !== null,
              })),
            }
          : null,
    };
  });
  const columns = rows.some((r) => r.employee) ? "withEmployee" : "accessOnly";
  const height = rows.some((r) => r.mayInvite || r.manage || r.employee) ? "actions" : "readOnly";
  const mayCreate = can(ctx, "users.create");

  return (
    <Page
      title="Team"
      back={{ href: "/", label: "Start" }}
      wide="full"
      action={mayCreate && <AddPersonButton />}
    >
      <ContainerQuery>
        {rows.length === 0 ? (
          <EmptyState title="Noch keine Personen vorhanden." />
        ) : (
          <div className={listSurface}>
            {/* Nur fürs Auge: jede Zeile trägt „Zugang“ und „WinWorker“ als eigene Überschrift. */}
            <div
              aria-hidden="true"
              className={cn(
                "hidden rounded-t-2xl border-b border-line bg-surface-2 px-6 py-4 text-base font-semibold text-muted @desktop:grid",
                rowColumns[columns],
              )}
            >
              <span>Person und Rolle</span>
              <span>{rows.some((r) => r.disabled || r.hasLogin !== null) && "Zugang"}</span>
              {columns === "withEmployee" && <span>WinWorker</span>}
            </div>
            <ul aria-label="Personen im Team" className={listGap}>
              {rows.map((member, index) => (
                <MemberRow key={member.id} member={member} index={index} columns={columns} height={height} />
              ))}
            </ul>
          </div>
        )}
      </ContainerQuery>
      {mayCreate && (
        <ContainerQuery>
          <section
            id={ADD_PERSON_SECTION_ID}
            aria-labelledby="person-hinzufuegen-titel"
            className="flex scroll-mt-20 flex-col gap-4 rounded-2xl border border-line bg-surface p-4 @tablet:p-5.5 @desktop:gap-5 @desktop:p-7.5"
          >
            <h2
              id="person-hinzufuegen-titel"
              className="text-[1.375rem] leading-tight font-bold @tablet:text-2xl"
            >
              Person hinzufügen
            </h2>
            <CreateUserForm roles={assignable} />
          </section>
        </ContainerQuery>
      )}
    </Page>
  );
}
