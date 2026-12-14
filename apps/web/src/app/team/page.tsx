import { assignableRoles, can } from "@malerhub/auth";
import { passkeys, roles, users } from "@malerhub/db";
import { asc, count, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { Notice, Page } from "@/components/ui";
import { db } from "@/server/db";
import { requireUser } from "@/server/session";
import { CreateUserForm } from "./create-user-form";
import { MemberActions } from "./member-actions";

export const metadata: Metadata = { title: "Team – MalerHub" };

export default async function TeamPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "users.view")) {
    return (
      <Page title="Team">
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

  return (
    <Page title="Team">
      <Link href="/" className="-mt-4 text-base text-sky-800 underline">
        ← Zurück
      </Link>
      <ul className="flex flex-col gap-3">
        {members.map((m) => (
          <li key={m.id} className="rounded-xl border-2 border-neutral-200 p-4">
            <div className="flex flex-col gap-1">
              <span className="text-lg font-semibold">{m.displayName}</span>
              <span className="text-base text-neutral-700">
                {m.roleLabel}
                {m.status !== "active" && " · gesperrt"}
                {mayInvite && (m.hasLogin ? " · Zugang eingerichtet" : " · noch kein Zugang")}
              </span>
            </div>
            {mayInvite &&
              m.status === "active" &&
              allowedRoles.includes(m.roleKey as (typeof allowedRoles)[number]) && (
                <MemberActions userId={m.id} displayName={m.displayName} hasLogin={m.hasLogin} />
              )}
          </li>
        ))}
      </ul>
      {can(ctx, "users.create") && (
        <section className="flex flex-col gap-3">
          <h2 className="text-2xl font-bold">Person hinzufügen</h2>
          <CreateUserForm
            roles={roleList.filter((r) => allowedRoles.includes(r.key as (typeof allowedRoles)[number]))}
          />
        </section>
      )}
    </Page>
  );
}
