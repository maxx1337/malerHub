import { InstallBanner } from "@/components/install-guide";
import { Page } from "@/components/page";
import { navItems } from "@/server/nav";
import { requireUser } from "@/server/session";
import { NavLink } from "./nav-link";
import { SignOutButton } from "./sign-out-button";

export default async function Home() {
  const { ctx, displayName } = await requireUser();
  const items = await navItems(ctx);
  return (
    <Page title="MalerHub">
      <p className="text-xl">
        Hallo <strong>{displayName}</strong>!
      </p>
      <InstallBanner />
      <nav className="flex flex-col gap-3 lg:grid lg:grid-cols-2 xl:grid-cols-3" aria-label="Bereiche">
        {items.map((i) => (
          <NavLink key={i.href} href={i.href}>
            {i.label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto lg:hidden">
        <SignOutButton />
      </div>
    </Page>
  );
}
