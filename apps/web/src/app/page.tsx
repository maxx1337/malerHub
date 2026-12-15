import { can } from "@malerhub/auth";
import { Page } from "@/components/ui";
import { MODULES } from "@/modules/registry";
import { tenantModules } from "@/server/modules";
import { requireUser } from "@/server/session";
import { NavLink } from "./nav-link";
import { SignOutButton } from "./sign-out-button";

export default async function Home() {
  const { ctx, displayName } = await requireUser();
  const enabled = await tenantModules(ctx);
  const modules = MODULES.filter((m) => enabled.includes(m.id) && (!m.permission || can(ctx, m.permission)));
  return (
    <Page title="MalerHub">
      <p className="text-xl">
        Hallo <strong>{displayName}</strong>!
      </p>
      <nav className="flex flex-col gap-3" aria-label="Bereiche">
        {can(ctx, "sites.view") && <NavLink href="/baustellen">Baustellen</NavLink>}
        {modules.map((m) => (
          <NavLink key={m.id} href={m.href}>
            {m.name}
          </NavLink>
        ))}
        {can(ctx, "users.view") && <NavLink href="/team">Team und Einladungen</NavLink>}
        {can(ctx, "imports.manage") && <NavLink href="/verwaltung/importe">WinWorker-Importe</NavLink>}
        {can(ctx, "audit.view") && (
          <NavLink href="/verwaltung/protokoll">Protokoll (wer hat was geändert)</NavLink>
        )}
        <NavLink href="/geraet">Dieses Handy (App, Benachrichtigungen, Kamera)</NavLink>
      </nav>
      <div className="mt-auto">
        <SignOutButton />
      </div>
    </Page>
  );
}
