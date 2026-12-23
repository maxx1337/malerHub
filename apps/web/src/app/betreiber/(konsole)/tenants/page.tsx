import type { Metadata } from "next";
import Link from "next/link";
import { requireOperator } from "@/server/operator";
import { createTenantAction } from "../../actions";
import { OperatorForm, TextField } from "../../operator-form";
import { OperatorPage, Panel, StatusBadge } from "../../operator-ui";

export const metadata: Metadata = { title: "Betriebe – MalerHub Betreiber" };

export default async function OperatorTenants() {
  const operator = await requireOperator();
  const tenants = await operator.db.listTenants(operator.id);
  return (
    <OperatorPage title="Betriebe" description={`${tenants.length} Betrieb(e)`}>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <ul className="flex flex-col gap-3">
          {tenants.map((t) => (
            <li key={t.id}>
              <Link
                href={`/betreiber/tenants/${t.slug}`}
                className="flex min-h-14 flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-line bg-surface p-4 hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="flex flex-col">
                  <span className="text-lg font-semibold">{t.name}</span>
                  <span className="text-base text-muted">
                    {t.slug} · {t.modules.length} Modul(e)
                  </span>
                </span>
                {t.status === "suspended" ? (
                  <StatusBadge health="warning">gesperrt</StatusBadge>
                ) : (
                  <StatusBadge health="ok">aktiv</StatusBadge>
                )}
              </Link>
            </li>
          ))}
        </ul>
        <Panel title="Betrieb anlegen">
          <OperatorForm action={createTenantAction} submitLabel="Betrieb anlegen">
            <TextField label="Name" name="name" required minLength={2} maxLength={100} />
            <TextField
              label="Kürzel"
              name="slug"
              required
              pattern="[a-z0-9][a-z0-9\-]{0,38}[a-z0-9]"
              hint="Für Anmelde-Links, z. B. maler-schmidt. Später nicht änderbar."
            />
          </OperatorForm>
        </Panel>
      </div>
    </OperatorPage>
  );
}
