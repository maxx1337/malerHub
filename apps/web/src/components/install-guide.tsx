"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { detectPlatform, type Platform } from "@/lib/device";
import { isStandalone } from "@/lib/pwa";
import {
  AndroidConfirm,
  AndroidInstallItem,
  AndroidMenu,
  HomeScreen,
  IosAddToHome,
  IosConfirm,
  IosShare,
} from "./install-guide-art";
import { Notice } from "./ui";

type Step = { title: string; text: React.ReactNode; art: React.ReactNode };

const IOS_STEPS: Step[] = [
  {
    title: "Teilen antippen",
    text: (
      <>
        Öffnen Sie MalerHub in <strong>Safari</strong>. Tippen Sie auf das Symbol <strong>Teilen</strong>{" "}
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
    art: <IosConfirm />,
  },
  {
    title: "MalerHub über das neue Symbol öffnen",
    text: (
      <>
        Ab jetzt immer <strong>über dieses Symbol</strong> starten, nicht über Safari. Beim ersten Öffnen
        melden Sie sich dort einmal an.
      </>
    ),
    art: <HomeScreen />,
  },
];

const ANDROID_STEPS: Step[] = [
  {
    title: "Menü öffnen",
    text: (
      <>
        Öffnen Sie MalerHub in <strong>Chrome</strong>. Tippen Sie oben rechts auf die{" "}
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
    art: <AndroidConfirm />,
  },
  {
    title: "MalerHub über das neue Symbol öffnen",
    text: (
      <>
        Ab jetzt immer <strong>über dieses Symbol</strong> starten, nicht über Chrome.
      </>
    ),
    art: <HomeScreen />,
  },
];

/**
 * Schritt-für-Schritt-Anleitung „App auf den Startbildschirm“ mit Bildern.
 * Ohne die App gehen Benachrichtigungen nicht (iPhone) bzw. nur unzuverlässig, deshalb der deutliche Hinweis.
 * Erkennung „schon installiert“ nur im Client; bis dahin wird die Anleitung gezeigt.
 */
export function InstallGuide({ platform }: { platform: Platform }) {
  // null: Prüfung im Browser läuft noch (nichts zeigen, sonst blitzt die Anleitung in der installierten App auf).
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => setInstalled(isStandalone()), []);

  if (installed === null) return null;
  if (installed) {
    return <Notice tone="success">MalerHub ist auf diesem Handy schon als App installiert.</Notice>;
  }
  if (platform === "other") {
    return <p>Im Browser-Menü „App installieren“ wählen. Am besten auf dem Handy öffnen.</p>;
  }

  const steps = platform === "ios" ? IOS_STEPS : ANDROID_STEPS;
  return (
    <div className="flex flex-col gap-5">
      <Notice tone="warning">
        <p className="text-xl font-bold">Wichtig: Bitte die App auf Ihr Handy legen</p>
        <p className="mt-1">
          Nur so bekommen Sie <strong>Benachrichtigungen</strong> und alles funktioniert zuverlässig, auch bei
          schlechtem Netz auf der Baustelle.
          {platform === "ios" && " Auf dem iPhone gehen Benachrichtigungen sonst gar nicht."}
        </p>
      </Notice>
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
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky-800 text-white"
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
    </div>
  );
}

/** Kleiner Hinweis auf der Startseite, solange die App nicht installiert ist (nur Handy). */
export function InstallBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(detectPlatform(navigator.userAgent) !== "other" && !isStandalone());
  }, []);
  if (!show) return null;
  return (
    <Link
      href="/geraet"
      className="block rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-950 underline-offset-2 hover:underline"
    >
      <strong>Noch nicht als App installiert?</strong> Ohne App keine Benachrichtigungen. Hier tippen für die
      Anleitung.
    </Link>
  );
}
