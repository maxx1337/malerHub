import { can } from "@malerhub/auth";
import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { NoAccess, Page } from "@/components/page";
import { LinkButton, Notice } from "@/components/ui";
import { cardList } from "@/lib/card";
import { PackageLink } from "@/modules/training/components/package-links";
import { TemplateForm } from "@/modules/training/components/template-form";
import { listTemplates } from "@/modules/training/content";
import { MODULE_ID } from "@/modules/training/domain";
import {
  FREE_PACKAGE_IDS,
  FREE_PACKAGES_PAGE,
  FREE_PACKAGES_PROVIDER,
  freePackages,
} from "@/modules/training/free-packages";
import { TOPIC_TEMPLATES } from "@/modules/training/templates";
import { db } from "@/server/db";
import { requireModule } from "@/server/modules";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Standardthemen" };

/** Fertige Startinhalte übernehmen; dazu Links zu Lernpaketen, die MalerHub nicht mitliefern darf. */
export default async function StandardTopicsPage() {
  const { ctx } = await requireUser();
  if (!can(ctx, "training.manage")) return <NoAccess title="Standardthemen" />;
  await requireModule(ctx, MODULE_ID);
  const templates = await listTemplates(db(), ctx);
  return (
    <Page title="Standardthemen" back={{ href: "/unterweisungen/themen", label: "Themen" }}>
      <p className="text-lg">
        Fertige Texte mit Quiz für Malerbetriebe. Sie werden als Entwurf angelegt. Niemand sieht sie, bevor
        Sie sie veröffentlichen.
      </p>
      <Notice tone="warning">
        Bitte jeden Text vor dem Veröffentlichen mit Ihrer Gefährdungsbeurteilung und den Betriebsanweisungen
        abgleichen, am besten mit Ihrer Fachkraft für Arbeitssicherheit.
      </Notice>
      <TemplateForm
        templates={templates.map((t) => ({
          id: t.id,
          title: t.title,
          detail: `Text und ${t.questions} Quizfragen${t.hazardous ? ", mit Gefahrstoff-Regeln" : ""}`,
          exists: t.exists,
        }))}
      />

      <section
        id="lernpakete"
        className="flex flex-col gap-4 border-t border-line pt-6"
        aria-labelledby="lernpakete-titel"
      >
        <h2 id="lernpakete-titel" className="text-2xl font-bold">
          Kostenlose Lernpakete
        </h2>
        <p className="text-lg">
          Kurse mit Bild und Ton von der {FREE_PACKAGES_PROVIDER} (SCORM 1.2). Wir dürfen sie nicht
          mitliefern. Ihr Betrieb darf sie selbst herunterladen und im Thema unter „Lernpaket“ hochladen, aber
          nicht verändern oder weitergeben.
        </p>
        <LinkButton
          variant="secondary"
          href={FREE_PACKAGES_PAGE}
          target="_blank"
          rel="noopener noreferrer"
          className="md:w-auto md:self-start"
        >
          Nutzungsbedingungen der {FREE_PACKAGES_PROVIDER}
          <ExternalLink aria-label="öffnet in neuem Fenster" className="size-5 shrink-0" />
        </LinkButton>
        <ul className={cardList} aria-labelledby="lernpakete-titel">
          {FREE_PACKAGE_IDS.map((id) => (
            <li key={id} className="flex flex-col px-4 py-2">
              {freePackages([id]).map((item) => (
                <PackageLink key={item.url} item={item} />
              ))}
              <span className="text-base text-muted">
                Passt zu:{" "}
                {TOPIC_TEMPLATES.filter((t) => t.packages.includes(id))
                  .map((t) => `„${t.title}“`)
                  .join(", ")}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </Page>
  );
}
