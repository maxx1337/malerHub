"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Brand } from "@/lib/brand";
import { detectPlatform, type IosLayout, iosLayout, type Platform } from "@/lib/device";
import { isStandalone } from "@/lib/pwa";
import { Illustration } from "./illustration";
import {
  AndroidConfirm,
  AndroidInstallItem,
  AndroidMenu,
  type AppLabel,
  HomeScreen,
  IosAddToHome,
  IosConfirm,
  IosMenuShare,
  IosMoreButton,
  IosPageMenuButton,
  IosShare,
} from "./install-guide-art";
import { Notice } from "./ui";

type Step = { title: string; text: React.ReactNode; art: React.ReactNode };

const openFromIcon = (app: AppLabel): Step => ({
  title: `${app.name} über das neue Symbol öffnen`,
  text: (
    <>
      Ab jetzt immer <strong>über dieses Symbol</strong> starten, nicht über Safari. Beim ersten Öffnen melden
      Sie sich dort einmal an.
    </>
  ),
  art: <HomeScreen app={app} />,
});

/** Tab-Layout „Unten“/„Oben“ (Safari-Einstellung) verrät der Browser nicht, daher als Satz im ersten Schritt. */
const shareInBar =
  "Ist das Teilen-Symbol (Quadrat mit Pfeil) schon zu sehen, gleich darauf tippen, weiter mit Schritt 3.";

/** Ab iOS 27: „Seitenmenü“ (drei Striche) in der Adressleiste, laut Apple-Anleitung für iOS 27. */
const iosStepsMenu = (app: AppLabel): Step[] => [
  {
    title: "Menü öffnen",
    text: (
      <>
        Öffnen Sie {app.name} in <strong>Safari</strong>. Tippen Sie unten in der Adressleiste auf das Symbol
        mit den <strong>drei Strichen</strong> (Seitenmenü). {shareInBar}
      </>
    ),
    art: <IosPageMenuButton />,
  },
  {
    title: "„Teilen“ antippen",
    text: (
      <>
        Im Menü auf <strong>„Teilen“</strong> tippen (Quadrat mit Pfeil nach oben).
      </>
    ),
    art: <IosMenuShare />,
  },
  {
    title: "„Zu Home-Bildschirm hinzufügen“ wählen",
    text: (
      <>
        In der Liste nach unten scrollen und <strong>„Zu Home-Bildschirm hinzufügen“</strong> antippen. Fehlt
        der Eintrag: ganz unten „Aktionen bearbeiten“ antippen und ihn dort hinzufügen.
      </>
    ),
    art: <IosAddToHome label="Zu Home-Bildschirm hinzufügen" />,
  },
  {
    title: "Hinzufügen",
    text: (
      <>
        <strong>„Als Web-App öffnen“</strong> einschalten (grün) und oben rechts auf{" "}
        <strong>„Hinzufügen“</strong> tippen.
      </>
    ),
    art: <IosConfirm app={app} webAppSwitch />,
  },
  openFromIcon(app),
];

/** iOS 26 (Safari-Layout „Kompakt“): Teilen steckt im Menü „•••“ neben der Adressleiste. */
const iosStepsCompact = (app: AppLabel): Step[] => [
  {
    title: "Menü öffnen",
    text: (
      <>
        Öffnen Sie {app.name} in <strong>Safari</strong>. Tippen Sie unten rechts neben der Adressleiste auf
        den runden Knopf mit den <strong>drei Punkten (•••)</strong>. {shareInBar}
      </>
    ),
    art: <IosMoreButton />,
  },
  {
    title: "„Teilen“ antippen",
    text: (
      <>
        Im Menü auf <strong>„Teilen“</strong> tippen (Quadrat mit Pfeil nach oben).
      </>
    ),
    art: <IosMenuShare />,
  },
  {
    title: "„Zum Home-Bildschirm“ wählen",
    text: (
      <>
        Etwas nach oben wischen, ggf. auf <strong>„Mehr“</strong> tippen, dann{" "}
        <strong>„Zum Home-Bildschirm“</strong> antippen.
      </>
    ),
    art: <IosAddToHome />,
  },
  {
    title: "Hinzufügen",
    text: (
      <>
        <strong>„Als Web-App öffnen“</strong> eingeschaltet lassen und oben rechts auf{" "}
        <strong>„Hinzufügen“</strong> tippen.
      </>
    ),
    art: <IosConfirm app={app} webAppSwitch />,
  },
  openFromIcon(app),
];

/** Bis iOS 18 (und ab iOS 26 mit Tab-Layout „Unten“ oder „Oben“): Teilen-Symbol direkt in der Leiste. */
const iosStepsClassic = (app: AppLabel): Step[] => [
  {
    title: "Teilen antippen",
    text: (
      <>
        Öffnen Sie {app.name} in <strong>Safari</strong>. Tippen Sie auf das Symbol <strong>Teilen</strong>{" "}
        (Quadrat mit Pfeil nach oben). Es sitzt am iPhone unten in der Leiste, am iPad oben.
      </>
    ),
    art: <IosShare />,
  },
  {
    title: "„Zum Home-Bildschirm“ wählen",
    text: (
      <>
        Im Menü etwas nach oben wischen und <strong>„Zum Home-Bildschirm“</strong> antippen.
      </>
    ),
    art: <IosAddToHome />,
  },
  {
    title: "Hinzufügen",
    text: (
      <>
        Oben rechts auf <strong>„Hinzufügen“</strong> tippen.
      </>
    ),
    art: <IosConfirm app={app} />,
  },
  openFromIcon(app),
];

const IOS_STEPS: Record<IosLayout, (app: AppLabel) => Step[]> = {
  menu: iosStepsMenu,
  compact: iosStepsCompact,
  classic: iosStepsClassic,
};

const IOS_LAYOUTS: IosLayout[] = ["menu", "compact", "classic"];

/** Frage zur Safari-Ansicht (aufklappbar), nur wenn die Version nicht erkennbar ist. */
const IOS_OTHER: Record<IosLayout, string> = {
  menu: "Sehen Sie in der Adressleiste drei Striche? Dann diese Schritte (ab iOS 27)",
  compact: "Sehen Sie neben der Adressleiste drei Punkte (•••)? Dann diese Schritte (iOS 26)",
  classic: "Sehen Sie unten in der Leiste direkt ein Teilen-Symbol? Dann diese Schritte",
};

const androidSteps = (app: AppLabel): Step[] => [
  {
    title: "Menü öffnen",
    text: (
      <>
        Öffnen Sie {app.name} in <strong>Chrome</strong>. Tippen Sie oben rechts auf die{" "}
        <strong>drei Punkte</strong>.
      </>
    ),
    art: <AndroidMenu />,
  },
  {
    title: "„App installieren“ wählen",
    text: (
      <>
        Tippen Sie auf <strong>„App installieren“</strong> oder{" "}
        <strong>„Zum Startbildschirm hinzufügen“</strong>.
      </>
    ),
    art: <AndroidInstallItem />,
  },
  {
    title: "Bestätigen",
    text: (
      <>
        Auf <strong>„Installieren“</strong> bzw. <strong>„Hinzufügen“</strong> tippen.
      </>
    ),
    art: <AndroidConfirm app={app} />,
  },
  {
    title: `${app.name} über das neue Symbol öffnen`,
    text: (
      <>
        Ab jetzt immer <strong>über dieses Symbol</strong> starten, nicht über Chrome.
      </>
    ),
    art: <HomeScreen app={app} />,
  },
];

/**
 * Schritt-für-Schritt-Anleitung „App auf den Startbildschirm“ mit Bildern.
 * Ohne die App gehen Benachrichtigungen nicht (iPhone) bzw. nur unzuverlässig, deshalb der deutliche Hinweis.
 * Erkennung „schon installiert“ nur im Client; bis dahin wird die Anleitung gezeigt.
 */
export function InstallGuide({ platform, brand }: { platform: Platform; brand: Brand }) {
  const app: AppLabel = { name: brand.shortName, icon: brand.icons?.["icon-192.png"] ?? null };
  // null: Prüfung im Browser läuft noch (nichts zeigen, sonst blitzt die Anleitung in der installierten App auf).
  const [installed, setInstalled] = useState<boolean | null>(null);
  // null: Safari-Version nicht erkennbar, dann die Ansichten zur Auswahl stellen.
  const [detected, setDetected] = useState<IosLayout | null>(null);
  useEffect(() => {
    setDetected(iosLayout(navigator.userAgent));
    setInstalled(isStandalone());
  }, []);

  if (installed === null) return null;
  if (installed) {
    return <Notice tone="success">{app.name} ist auf diesem Handy schon als App installiert.</Notice>;
  }
  if (platform === "other") {
    return <p>Im Browser-Menü „App installieren“ wählen. Am besten auf dem Handy öffnen.</p>;
  }

  const layout = detected ?? "compact";
  const steps = platform === "ios" ? IOS_STEPS[layout](app) : androidSteps(app);
  return (
    <div className="flex flex-col gap-5">
      <Illustration name="onboarding-install" className="mx-auto h-60 w-auto rounded-xl sm:h-72" />
      <Notice tone="warning">
        <p className="text-xl font-bold">Wichtig: Bitte die App auf Ihr Handy legen</p>
        <p className="mt-1">
          Nur so bekommen Sie <strong>Benachrichtigungen</strong> und alles funktioniert zuverlässig, auch bei
          schlechtem Netz auf der Baustelle.
          {platform === "ios" && " Auf dem iPhone gehen Benachrichtigungen sonst gar nicht."}
        </p>
      </Notice>
      <StepList steps={steps} />
      {platform === "ios" &&
        detected === null &&
        IOS_LAYOUTS.filter((other) => other !== layout).map((other) => (
          <details key={other} className="rounded-xl border border-line bg-surface p-4">
            <summary className="min-h-12 cursor-pointer py-2 text-lg font-semibold">
              {IOS_OTHER[other]}
            </summary>
            <div className="mt-4">
              <StepList steps={IOS_STEPS[other](app)} />
            </div>
          </details>
        ))}
    </div>
  );
}

function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="flex flex-col gap-6">
      {steps.map((step, i) => (
        <li
          key={step.title}
          className="guide-step flex flex-col gap-2"
          style={{ "--i": i } as React.CSSProperties}
        >
          <h3 className="flex items-center gap-3 text-xl font-bold">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent"
            >
              {i + 1}
            </span>
            <span>
              <span className="sr-only">Schritt {i + 1}: </span>
              {step.title}
            </span>
          </h3>
          <p>{step.text}</p>
          {step.art}
        </li>
      ))}
    </ol>
  );
}

/** Kleiner Hinweis auf der Startseite, solange die App nicht installiert ist (nur Handy). */
export function InstallBanner() {
  const [platform, setPlatform] = useState<Platform>("other");
  useEffect(() => {
    if (!isStandalone()) setPlatform(detectPlatform(navigator.userAgent));
  }, []);
  if (platform === "other") return null;
  return (
    <Link
      href="/geraet"
      className="block rounded-xl border border-warning/50 bg-warning-subtle p-4 text-fg underline-offset-2 hover:underline"
    >
      <strong>Noch nicht als App installiert?</strong>{" "}
      {platform === "ios"
        ? "Ohne App keine Benachrichtigungen."
        : "Als App läuft alles zuverlässiger, auch bei schlechtem Netz."}{" "}
      Hier tippen für die Anleitung.
    </Link>
  );
}
