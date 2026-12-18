import { assignableRoles, can } from "@malerhub/auth";
import { passkeys, roles, users } from "@malerhub/db";
import { asc, count, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { ContainerQuery, cardGrid } from "@/components/list-detail";
import { Page } from "@/components/page";
import { Notice } from "@/components/ui";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { CreateUserForm } from "./create-user-form";
import { MemberActions } from "./member-actions";
import { MemberAdmin } from "./member-admin";

export const metadata: Metadata = { title: "Team – MalerHub" };

export default async function TeamPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "users.view")) {
    return (
      <Page title="Team" back={{ href: "/", label: "Start" }}>
        <Notice tone="error">Dafür haben Sie keine Berechtigung.</Notice>
      </Page>
    );
  }
  const mayInvite = can(ctx, "invitations.create");

  const { members, roleList } = await db().withTenant(ctx, async (tx) => {
    const members = await tx
      .select({
        id: users.id,
        displayName: users.displayName,
        roleKey: users.roleKey,
        roleLabel: roles.label,
        status: users.status,
      })
      .from(users)
      .innerJoin(roles, eq(roles.key, users.roleKey))
      .orderBy(asc(roles.sortOrder), asc(users.displayName));
    // Nur „eingerichtet ja/nein“ – Admin/Büro sehen Passkeys per RLS, Geschäftsführung nicht.
    const withPasskey = mayInvite
      ? await tx.select({ userId: passkeys.userId, n: count() }).from(passkeys).groupBy(passkeys.userId)
      : [];
    const roleList = await tx
      .select({ key: roles.key, label: roles.label })
      .from(roles)
      .orderBy(asc(roles.sortOrder));
    const setUp = new Set(withPasskey.map((r) => r.userId));
    return { members: members.map((m) => ({ ...m, hasLogin: setUp.has(m.id) })), roleList };
  });
  const allowedRoles = assignableRoles(ctx);
  const isAllowed = (roleKey: string) => allowedRoles.includes(roleKey as (typeof allowedRoles)[number]);
  const assignable = roleList.filter((r) => isAllowed(r.key));
  const mayManage = can(ctx, "users.manage");
  const mayDelete = can(ctx, "users.delete");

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
