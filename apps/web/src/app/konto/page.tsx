import { Download } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { SignOutButton } from "@/app/sign-out-button";
import { Page } from "@/components/page";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { myPushMutes, pushTopicsFor } from "@/modules/push-mutes";
import { formatMinute, myQuietHours } from "@/modules/quiet-hours";
import { myAccount } from "@/server/account";
import { db } from "@/server/db";
import { tenantModules } from "@/server/modules";
import { requireUser } from "@/server/session";
import { PushTopics } from "./push-topics";
import { QuietHoursForm } from "./quiet-hours-form";
import { SectionCard } from "./section-card";
import { SignOutOthers } from "./sign-out-others";
import { ThemePicker } from "./theme-picker";

export const metadata: Metadata = { title: "Mein Konto" };

const day = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" });

/**
 * Mein Konto: Darstellung, was MalerHub über mich speichert, wo ich angemeldet bin. Ändern von Name
 * oder E-Mail macht das Büro (Team), damit Einladungen und Zuständigkeiten stimmen.
 */
export default async function AccountPage() {
  const { ctx, sessionId } = await requireUser();
  const [account, jar, modules, muted] = await Promise.all([
    myAccount(db(), ctx, sessionId),
    cookies(),
    tenantModules(ctx),
    myPushMutes(db(), ctx),
  ]);
  const quiet = await myQuietHours(db(), ctx);
  const topics = pushTopicsFor(ctx, modules);
  if (!account) return null;
  const others = account.sessions.filter((s) => !s.current).length;
  return (
    <Page title="Mein Konto" back={{ href: "/", label: "Start" }}>
      <SectionCard title="Darstellung">
        <ThemePicker initial={parseTheme(jar.get(THEME_COOKIE)?.value)} />
      </SectionCard>

      <SectionCard title="Ruhezeit">
        <p className="text-base text-muted">
          In dieser Zeit kommen keine Benachrichtigungen. Was in der Ruhezeit passiert, meldet MalerHub danach
          mit einem einzigen Hinweis. Gilt für alle Ihre Geräte, in deutscher Zeit.
        </p>
        <QuietHoursForm
          initial={{
            enabled: quiet.enabled,
            start: formatMinute(quiet.startMinute),
            end: formatMinute(quiet.endMinute),
            weekends: quiet.weekends,
          }}
        />
      </SectionCard>

      {topics.length > 0 && (
        <SectionCard title="Benachrichtigungen">
          <PushTopics options={topics} muted={[...muted]} />
          <p className="text-base text-muted">
            Gilt für alle Ihre Geräte. Hinweise zu Ihrer eigenen Führerscheinkontrolle und zu Ihren
            Unterweisungen kommen immer. Ob dieses Gerät überhaupt Benachrichtigungen bekommt, stellen Sie
            unter{" "}
            <Link href="/geraet" className="font-semibold text-accent underline">
              Dieses Gerät
            </Link>{" "}
            ein.
          </p>
        </SectionCard>
      )}

      <SectionCard title="Meine Daten">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-lg">
          <dt className="text-muted">Name</dt>
          <dd>{account.displayName}</dd>
          <dt className="text-muted">E-Mail</dt>
          <dd className="break-all">{account.email ?? "keine"}</dd>
          <dt className="text-muted">Rolle</dt>
          <dd>{account.roleLabel}</dd>
          <dt className="text-muted">Betrieb</dt>
          <dd>{account.tenantName}</dd>
        </dl>
        <p className="text-base text-muted">Stimmt etwas nicht? Das Büro kann es ändern.</p>
        {/* Normaler Link (kein next/link): Download einer Datei, keine Seite. */}
        <a
          href="/konto/daten"
          download
          className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-5 text-lg font-semibold hover:bg-surface-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent sm:self-start"
        >
          <Download aria-hidden="true" className="size-6" />
          Meine Daten herunterladen
        </a>
        <p className="text-base text-muted">
          Alles, was MalerHub zu Ihrer Person gespeichert hat (Konto, Führerscheinkontrolle, eigene
          Meldungen), als Datei.
        </p>
      </SectionCard>

      <SectionCard title="Angemeldet">
        <ul aria-label="Anmeldungen" className="flex flex-col gap-2">
          {account.sessions.map((s) => (
            <li key={s.id} className="rounded-xl border border-line p-4">
              <p className="text-lg font-semibold">
                {s.current ? "Dieses Gerät" : "Anderes Gerät oder Browser"}
              </p>
            </li>
          ))}
        </ul>
        <SignOutOthers others={others} />
        <p className="text-base text-muted">
          MalerHub speichert zu Anmeldungen keine IP-Adresse, keinen Gerätenamen und zeigt keine Zeiten, damit
          niemand Anmeldungen auswerten kann.
        </p>
      </SectionCard>

      <SectionCard title="Passkeys">
        {account.passkeys.length === 0 ? (
          <p className="text-lg">Kein Passkey eingerichtet (Anmeldung über Microsoft oder Einladungslink).</p>
        ) : (
          <ul aria-label="Passkeys" className="flex flex-col gap-2">
            {account.passkeys.map((p) => (
              <li key={p.id} className="rounded-xl border border-line p-4">
                <p className="text-lg font-semibold">{p.name ?? "Passkey"}</p>
                <p className="text-base text-muted">
                  {p.synced ? "Auf mehreren Geräten (synchronisiert)" : "Nur auf einem Gerät"}
                  {p.createdAt && `, eingerichtet am ${day.format(p.createdAt)}`}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="text-base text-muted">Neues Handy? Das Büro schickt einen neuen Einladungslink.</p>
      </SectionCard>

      {/* Hier statt in „Mehr“: Abmelden soll niemand mit dem Daumen aus Versehen treffen. */}
      <div className="xl:hidden">
        <SignOutButton />
      </div>
    </Page>
  );
}
