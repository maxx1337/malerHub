import { customDomainUrl, domainVerificationRecord } from "@malerhub/shared/custom-domain";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { checkboxClass, inputClass } from "@/components/form";
import { Button } from "@/components/ui";
import { MODULES } from "@/modules/registry";
import { serverEnv } from "@/server/env";
import { requireOperator } from "@/server/operator";
import {
  createAdminAction,
  createImportKeyAction,
  disableEntraAction,
  inviteAdminAction,
  removeDomainAction,
  revokeImportKeyAction,
  saveEntraAction,
  setDomainAction,
  updateTenantAction,
  verifyDomainAction,
} from "../../../actions";
import { OperatorForm, TextField } from "../../../operator-form";
import { OperatorPage } from "../../../operator-ui";

export const metadata: Metadata = { title: "Betrieb – MalerHub Betreiber" };

const date = (d: Date) => d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t-2 border-line pt-5">
      <h2 className="text-2xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

export default async function OperatorTenantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const operator = await requireOperator();
  const tenant = await operator.db.tenantBySlug(operator.id, slug);
  if (!tenant) notFound();
  const details = await operator.db.tenantDetails(operator.id, tenant.id);
  const defaultUrl = serverEnv().APP_URL;
  const { domain } = details;
  // Links und Microsoft-Rückleitung gelten für die Adresse, unter der der Betrieb arbeitet.
  const appUrl = domain?.verifiedAt ? customDomainUrl(defaultUrl, domain.hostname) : defaultUrl;

  return (
    <OperatorPage
      title={tenant.name}
      back={{ href: "/betreiber/tenants", label: "Alle Betriebe" }}
      description={`Kürzel: ${tenant.slug} · angelegt ${date(tenant.createdAt)}`}
      actions={
        <Link
          href={`/betreiber/sync#${tenant.slug}`}
          className="flex min-h-12 items-center rounded-xl px-3 text-lg font-semibold text-accent hover:bg-accent-subtle focus-visible:outline-3 focus-visible:outline-accent"
        >
          Sync-Läufe ansehen
        </Link>
      }
    >
      <div className="flex max-w-3xl flex-col gap-6">
        <Section title="Stammdaten und Module">
          <OperatorForm action={updateTenantAction.bind(null, slug)} submitLabel="Speichern">
            <TextField
              label="Name"
              name="name"
              required
              minLength={2}
              maxLength={100}
              defaultValue={tenant.name}
            />
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Status</span>
              <select name="status" defaultValue={tenant.status} className={inputClass}>
                <option value="active">aktiv</option>
                <option value="suspended">gesperrt (niemand kann sich anmelden)</option>
              </select>
            </label>
            <fieldset className="flex flex-col gap-2">
              <legend className="font-semibold">Module</legend>
              {MODULES.map((m) => (
                <label key={m.id} className="flex min-h-12 items-center gap-3 text-lg">
                  <input
                    type="checkbox"
                    name="modules"
                    value={m.id}
                    defaultChecked={tenant.modules.includes(m.id)}
                    className={checkboxClass}
                  />
                  {m.name}
                </label>
              ))}
              <span className="text-base text-muted">Ausschalten löscht keine Daten.</span>
            </fieldset>
          </OperatorForm>
        </Section>

        <Section title="Admins des Betriebs">
          <ul className="flex flex-col gap-3">
            {details.admins.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 rounded-xl border-2 border-line p-4">
                <span className="text-lg font-semibold">{a.displayName}</span>
                <span className="text-base text-muted">
                  {a.email ?? "ohne E-Mail"}
                  {a.status !== "active" && " · gesperrt"}
                  {a.inviteUsed ? " · Einladung eingelöst" : " · Einladung noch nicht eingelöst"}
                </span>
                {a.status === "active" && (
                  <OperatorForm
                    action={inviteAdminAction.bind(null, slug)}
                    submitLabel="Neuen Einladungslink erzeugen"
                    variant="secondary"
                  >
                    <input type="hidden" name="userId" value={a.id} />
                  </OperatorForm>
                )}
              </li>
            ))}
          </ul>
          <h3 className="text-xl font-semibold">Admin hinzufügen</h3>
          <OperatorForm action={createAdminAction.bind(null, slug)} submitLabel="Admin anlegen und einladen">
            <TextField label="Name" name="displayName" required minLength={2} maxLength={100} />
            <TextField
              label="E-Mail (freiwillig)"
              name="email"
              type="email"
              hint="Nur für Microsoft-Anmeldung nötig."
            />
          </OperatorForm>
          <p className="text-base text-muted">
            Weitere Personen legt der Admin selbst in der App an. Mitarbeitende sehen Sie hier bewusst nicht.
          </p>
        </Section>

        <Section title="Import-Schlüssel (WinWorker-Sync)">
          <ul className="flex flex-col gap-2">
            {details.importKeys.map((k) => (
              <li key={k.id} className="flex flex-col gap-2 rounded-xl border-2 border-line p-4">
                <span className="text-lg font-semibold">{k.name}</span>
                <span className="text-base text-muted">
                  {k.keyPrefix}… · erstellt {date(k.createdAt)}
                  {k.revokedAt && ` · widerrufen ${date(k.revokedAt)}`}
                </span>
                {!k.revokedAt && (
                  <form action={revokeImportKeyAction.bind(null, slug)}>
                    <input type="hidden" name="keyId" value={k.id} />
                    <Button type="submit" variant="danger">
                      Widerrufen
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          <OperatorForm action={createImportKeyAction.bind(null, slug)} submitLabel="Schlüssel erstellen">
            <TextField
              label="Bezeichnung"
              name="name"
              required
              minLength={2}
              maxLength={100}
              placeholder="Büro-Server"
            />
          </OperatorForm>
        </Section>

        <Section title="Eigene Adresse">
          {domain ? (
            <>
              <p className="text-lg font-semibold">
                {domain.hostname} ·{" "}
                {domain.verifiedAt ? `bestätigt ${date(domain.verifiedAt)}` : "noch nicht bestätigt"}
              </p>
              {!domain.verifiedAt && (
                <>
                  <p className="text-base">Der Betrieb legt bei seinem DNS-Anbieter zwei Einträge an:</p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-surface-2 p-4 text-base">
                    <dt className="font-semibold">CNAME</dt>
                    <dd className="break-all">
                      {domain.hostname} → {new URL(defaultUrl).hostname}
                    </dd>
                    <dt className="font-semibold">TXT</dt>
                    <dd className="break-all">
                      {domainVerificationRecord(domain.hostname)} ={" "}
                      <span className="select-all">{domain.verificationToken}</span>
                    </dd>
                  </dl>
                  <OperatorForm
                    action={verifyDomainAction.bind(null, slug)}
                    submitLabel="DNS prüfen und bestätigen"
                  />
                </>
              )}
              <p className="text-base text-muted">
                Wichtig: Passkeys gelten nur für die Adresse, unter der sie eingerichtet wurden. Nach dem
                Wechsel braucht jede Person einen neuen Einladungslink (Team → Login zurücksetzen).
              </p>
              <form action={removeDomainAction.bind(null, slug)}>
                <Button type="submit" variant="danger">
                  Eigene Adresse entfernen
                </Button>
              </form>
            </>
          ) : (
            <p className="text-base">Keine. Der Betrieb nutzt {new URL(defaultUrl).hostname}.</p>
          )}
          <OperatorForm
            action={setDomainAction.bind(null, slug)}
            submitLabel={domain ? "Adresse ändern" : "Adresse eintragen"}
          >
            <TextField
              label="Adresse"
              name="hostname"
              required
              maxLength={253}
              placeholder="app.betrieb.de"
              hint="Ohne https://. Ändern setzt die Bestätigung zurück."
            />
          </OperatorForm>
        </Section>

        <Section title="Microsoft-Anmeldung (Entra)">
          <p className="text-base">
            {details.entra
              ? `${details.entra.enabled ? "Eingerichtet" : "Abgeschaltet"} · Client-ID ${details.entra.clientId} · geändert ${date(details.entra.updatedAt)}`
              : "Nicht eingerichtet."}
          </p>
          <p className="text-base text-muted">
            Umleitungs-URI (Web): {new URL("/api/auth/entra/callback", defaultUrl).toString()}
            {appUrl !== defaultUrl && ` und ${new URL("/api/auth/entra/callback", appUrl).toString()}`}
            <br />
            Anmelde-Link fürs Büro: {new URL(`/anmelden?betrieb=${tenant.slug}`, appUrl).toString()}
          </p>
          <OperatorForm action={saveEntraAction.bind(null, slug)} submitLabel="Einrichten / ändern">
            <TextField
              label="Verzeichnis-ID (Tenant-ID)"
              name="directoryId"
              required
              defaultValue={details.entra?.directoryId}
            />
            <TextField
              label="Anwendungs-ID (Client-ID)"
              name="clientId"
              required
              defaultValue={details.entra?.clientId}
            />
            <TextField
              label="Client-Secret"
              name="clientSecret"
              type="password"
              required
              hint="Wird verschlüsselt gespeichert und nie wieder angezeigt."
            />
          </OperatorForm>
          {details.entra?.enabled && (
            <form action={disableEntraAction.bind(null, slug)}>
              <Button type="submit" variant="danger">
                Microsoft-Anmeldung abschalten
              </Button>
            </form>
          )}
        </Section>
      </div>
    </OperatorPage>
  );
}
