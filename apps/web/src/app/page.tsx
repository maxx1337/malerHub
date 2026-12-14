import { can } from "@malerhub/auth";
import Link from "next/link";
import { Page } from "@/components/ui";
import { requireUser } from "@/server/session";
import { SignOutButton } from "./sign-out-button";

export default async function Home() {
  const { ctx, displayName } = await requireUser();
  return (
    <Page title="MalerHub">
      <p className="text-xl">
        Hallo <strong>{displayName}</strong>!
      </p>
      <nav className="flex flex-col gap-3" aria-label="Bereiche">
        {can(ctx, "users.view") && <NavLink href="/team">Team und Einladungen</NavLink>}
        <NavLink href="/geraet">Dieses Handy (App, Benachrichtigungen, Kamera)</NavLink>
      </nav>
      <p className="text-base text-neutral-700">Weitere Bereiche folgen.</p>
      <div className="mt-auto">
        <SignOutButton />
      </div>
    </Page>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex min-h-14 items-center rounded-xl border-2 border-neutral-300 px-5 text-lg font-semibold hover:bg-neutral-100"
    >
      {children}
    </Link>
  );
}
