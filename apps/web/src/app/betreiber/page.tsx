import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/page";
import { requireOperator } from "@/server/operator";
import { createTenantAction } from "./actions";
import { Field, OperatorForm } from "./operator-form";
import { OperatorSignOut } from "./sign-out";

export const metadata: Metadata = { title: "Betriebe – MalerHub Betreiber" };

export default async function OperatorHome() {
  const operator = await requireOperator();
  const tenants = await operator.db.listTenants(operator.id);
  return (
    <Page title="Betriebe" shell={false}>
      <p className="text-base text-neutral-700">Angemeldet als Betreiber: {operator.displayName}</p>
      <ul className="flex flex-col gap-3">
        {tenants.map((t) => (
          <li key={t.id}>
            <Link
              href={`/betreiber/betriebe/${t.slug}`}
              className="flex min-h-14 flex-col justify-center rounded-xl border-2 border-neutral-200 p-4 hover:bg-neutral-50"
            >
              <span className="text-lg font-semibold">{t.name}</span>
              <span className="text-base text-neutral-700">
                {t.slug}
                {t.status === "suspended" && " · gesperrt"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold">Betrieb anlegen</h2>
        <OperatorForm action={createTenantAction} submitLabel="Betrieb anlegen">
          <Field label="Name" name="name" required minLength={2} maxLength={100} />
          <Field
            label="Kürzel"
            name="slug"
            required
            pattern="[a-z0-9][a-z0-9\-]{0,38}[a-z0-9]"
            hint="Für Anmelde-Links, z. B. maler-schmidt. Später nicht änderbar."
          />
        </OperatorForm>
      </section>
      <div className="mt-auto">
        <OperatorSignOut />
      </div>
    </Page>
  );
}
