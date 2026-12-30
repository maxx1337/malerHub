import { assignableRoles, can } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { db } from "@/server/db";
import { listEmployeeLinks } from "@/server/employee-links";
import { listTeam } from "@/server/team";
import type { MemberRowData } from "./member-row";

/** Personen mit allem, was die angemeldete Person sehen und tun darf (Teamliste und Personenseite). */
export async function loadMemberRows(ctx: TenantContext) {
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
  return { rows, roles: roleList, assignable };
}
