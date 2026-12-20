import { assignableRoles, can } from "@malerhub/auth";
import type { Metadata } from "next";
import { ContainerQuery, cardGrid } from "@/components/list-detail";
import { NoAccess, Page } from "@/components/page";
import { db } from "@/server/db";
import { listEmployeeLinks } from "@/server/employee-links";
import { requireUser } from "@/server/session";
import { listTeam } from "@/server/team";
import { CreateUserForm } from "./create-user-form";
import { MemberActions } from "./member-actions";
import { MemberAdmin } from "./member-admin";
import { MemberEmployee } from "./member-employee";

export const metadata: Metadata = { title: "Team – MalerHub" };

export default async function TeamPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "users.view")) return <NoAccess title="Team" />;
  const mayInvite = can(ctx, "invitations.create");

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

  return (
    <Page title="Team" back={{ href: "/", label: "Start" }} wide>
      <ContainerQuery>
        <ul className={cardGrid}>
          {members.map((m) => (
            <li key={m.id} className="rounded-xl border-2 border-line p-4">
              <div className="flex flex-col gap-1">
                <span className="text-lg font-semibold">{m.displayName}</span>
                <span className="text-base text-muted">
                  {m.roleLabel}
                  {m.status !== "active" && " · gesperrt"}
                  {mayInvite && (m.hasLogin ? " · Zugang eingerichtet" : " · noch kein Zugang")}
                </span>
              </div>
              {mayInvite && m.status === "active" && isAllowed(m.roleKey) && (
                <MemberActions userId={m.id} displayName={m.displayName} hasLogin={m.hasLogin} />
              )}
              {links && links.options.length > 0 && isAllowed(m.roleKey) && (
                <MemberEmployee
                  userId={m.id}
                  displayName={m.displayName}
                  linkedLabel={employeeOf(m.id)?.label ?? null}
                  currentId={links.linkByUser[m.id] ?? null}
                  suggestedId={links.suggestions[m.id] ?? null}
                  choices={links.options.map((o) => ({
                    externalId: o.externalId,
                    label: o.label,
                    taken: o.linkedUserId !== null,
                  }))}
                />
              )}
              {mayManage && m.id !== ctx.userId && isAllowed(m.roleKey) && (
                <MemberAdmin
                  userId={m.id}
                  displayName={m.displayName}
                  roleKey={m.roleKey}
                  disabled={m.status !== "active"}
                  roles={assignable}
                  mayDelete={mayDelete}
                />
              )}
            </li>
          ))}
        </ul>
      </ContainerQuery>
      {can(ctx, "users.create") && (
        <section className="flex flex-col gap-3">
          <h2 className="text-2xl font-bold">Person hinzufügen</h2>
          <CreateUserForm roles={assignable} />
        </section>
      )}
    </Page>
  );
}
