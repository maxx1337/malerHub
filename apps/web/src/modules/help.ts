import { can, type Permission } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { MODULE_ID as ANNOUNCEMENTS_MODULE } from "./announcements/domain";
import { MODULE_ID as LICENSE_MODULE } from "./license-check/domain";
import { MODULE_ID as REPORTS_MODULE } from "./reports/domain";
import { MODULE_ID as TRAINING_MODULE } from "./training/domain";

/**
 * Hilfe (`/hilfe`): kurze Anleitungen in einfacher Sprache, je nach Rolle und eingeschalteten
 * Modulen. Bewusst allgemein, nichts Betriebsspezifisches (AGENTS.md).
 */
export interface HelpTopic {
  id: string;
  title: string;
  /** Absätze bzw. Schritte (bei `steps`). */
  lines: string[];
  steps?: boolean;
  link?: { href: string; label: string };
  module?: string;
  permission?: Permission;
}

const TOPICS: HelpTopic[] = [
  {
    id: "melden",
    title: "Etwas von der Baustelle melden",
    module: REPORTS_MODULE,
    steps: true,
    lines: [
      "Unten auf „Meldungen“ tippen (Büro: „Neue Meldung“).",
      "Art wählen: Mangel, Schaden, Material fehlt oder Sonstiges.",
      "Baustelle wählen, wenn es um eine bestimmte geht. Sind Sie eingeplant, stehen Ihre Baustellen oben in der Liste.",
      "Kurz aufschreiben, was los ist. Bitte keine Namen von Kunden oder Kollegen.",
      "Wenn es hilft: „Foto hinzufügen“ und ein Foto machen.",
      "„Meldung abschicken“ tippen. Das Büro bekommt Bescheid.",
    ],
    link: { href: "/meldungen/neu", label: "Meldung erfassen" },
  },
  {
    id: "offline",
    title: "Kein Netz auf der Baustelle?",
    module: REPORTS_MODULE,
    lines: [
      "Sie können trotzdem melden. Die Meldung bleibt auf dem Handy und wird automatisch gesendet, sobald wieder Netz da ist und MalerHub offen ist.",
      "Oben steht dann zum Beispiel „1 Meldung wartet“. Bitte nicht abmelden, solange etwas wartet.",
    ],
  },
  {
    id: "antwort",
    title: "Hat das Büro meine Meldung gesehen?",
    module: REPORTS_MODULE,
    lines: [
      "Unter „Meine Meldungen“ zeigt ein Haken „Gesendet“, zwei blaue Haken „Gesehen“. Daneben steht der Stand: „Offen“, „In Arbeit“ oder „Erledigt am …“.",
      "Nimmt das Büro sie in Arbeit oder erledigt sie, bekommen Sie eine Benachrichtigung. Hat das Büro etwas dazu geschrieben, steht es bei der Meldung unter „Antwort vom Büro“.",
    ],
  },
  {
    id: "meldungen-bearbeiten",
    title: "Meldungen bearbeiten",
    module: REPORTS_MODULE,
    permission: "reports.manage",
    steps: true,
    lines: [
      "„Meldungen“ zeigt alle offenen Meldungen, die neuesten oben.",
      "Ist etwas geklärt, auf „Erledigt“ tippen. Darüber können Sie eine kurze Antwort an die Baustelle schreiben.",
      "Versehentlich erledigt? Unter „Erledigt“ auf „Wieder öffnen“ tippen.",
      "Erledigte Meldungen werden nach 90 Tagen samt Foto gelöscht.",
    ],
    link: { href: "/meldungen/alle", label: "Zu den Meldungen" },
  },
  {
    id: "fuehrerschein",
    title: "Führerscheinkontrolle: Fotos machen",
    module: LICENSE_MODULE,
    steps: true,
    lines: [
      "Wenn eine Kontrolle fällig ist, steht sie unter „Heute“ und Sie bekommen eine Benachrichtigung.",
      "„Führerscheinkontrolle“ öffnen (am Handy unter „Mehr“) und Vorder- und Rückseite fotografieren.",
      "Das Büro prüft die Fotos. Danach werden die Fotos sofort gelöscht, gespeichert bleibt nur das Ergebnis.",
      "Waren die Fotos unscharf, steht dort der Grund. Dann bitte neu fotografieren.",
    ],
    link: { href: "/fuehrerschein", label: "Zur Führerscheinkontrolle" },
  },
  {
    id: "fuehrerschein-pruefen",
    title: "Führerscheine prüfen",
    module: LICENSE_MODULE,
    permission: "license.review",
    lines: [
      "Eingereichte Kontrollen stehen unter „Heute“. Fotos ansehen, Klassen und Ablaufdatum eintragen und bestätigen, oder mit Grund ablehnen.",
      "Den eigenen Führerschein prüft immer eine andere Person.",
      "Den Nachweis als PDF gibt es in der Fahrerliste.",
    ],
  },
  {
    id: "unterweisung",
    title: "Unterweisung machen",
    module: TRAINING_MODULE,
    steps: true,
    lines: [
      "Ist eine Unterweisung fällig, steht sie unter „Heute“ und Sie bekommen eine Benachrichtigung.",
      "„Unterweisungen“ öffnen (am Handy unter „Mehr“), das Thema antippen und den Inhalt durcharbeiten.",
      "Quiz beantworten. Stimmt etwas nicht, steht dort warum. Sie können es beliebig oft wiederholen, Fehler werden nicht gespeichert.",
      "Etwas ist unklar? „Rückfrage stellen“ schickt Ihre Frage an die Personen, die unterweisen.",
      "Bei vielen Themen folgt ein kurzes Gespräch. Danach unterschreiben Sie auf dem Handy.",
    ],
    link: { href: "/unterweisungen", label: "Zu meinen Unterweisungen" },
  },
  {
    id: "unterweisung-verwalten",
    title: "Unterweisungen anlegen und zuweisen",
    module: TRAINING_MODULE,
    permission: "training.manage",
    steps: true,
    lines: [
      "Unter „Unterweisungen“ auf „Themen“ tippen. „Standardthemen“ legt fertige Texte mit Quiz als Entwurf an, „Neues Thema“ ein eigenes.",
      "Entwurf prüfen und an Ihren Betrieb anpassen. Statt Text und Quiz geht auch ein Lernpaket (SCORM 1.2, ZIP-Datei). Links zu kostenlosen Paketen stehen unter „Standardthemen“.",
      "Entwurf veröffentlichen, dann unter „Personen“ zuweisen und das Datum wählen.",
      "Für Personen unter 18 einen Abstand von höchstens 6 Monaten einstellen.",
      "In der Übersicht gibt es den Nachweis als PDF und eine Liste zum Unterschreiben auf Papier.",
    ],
    link: { href: "/unterweisungen/themen", label: "Zu den Themen" },
  },
  {
    id: "unterweisung-gespraech",
    title: "Gespräche zur Unterweisung bestätigen",
    module: TRAINING_MODULE,
    permission: "training.instruct",
    lines: [
      "Besprechen Sie das Thema am Arbeitsplatz, allein oder mit mehreren. Danach unter „Gespräche“ die Personen ankreuzen und bestätigen.",
      "Rückfragen stehen unter „Rückfragen“. Antworten Sie in der App oder klären Sie es persönlich.",
      "Das eigene Gespräch bestätigt immer eine andere Person.",
    ],
    link: { href: "/unterweisungen/gespraech", label: "Zu den Gesprächen" },
  },
  {
    id: "aushaenge",
    title: "Aushänge lesen",
    module: ANNOUNCEMENTS_MODULE,
    lines: [
      "Unter „Aushänge“ steht, was das Büro allen mitteilt, zum Beispiel Betriebsurlaub. Neue Aushänge sind markiert und stehen unter „Heute“.",
    ],
    link: { href: "/aushaenge", label: "Zu den Aushängen" },
  },
  {
    id: "aushang-schreiben",
    title: "Aushang schreiben",
    module: ANNOUNCEMENTS_MODULE,
    permission: "announcements.manage",
    lines: [
      "Unter „Aushänge“ auf „Neuer Aushang“ tippen. Wichtiges oben anheften. Mit „gilt bis“ verschwindet der Aushang danach von selbst.",
      "Mit den Knöpfen über dem Text gestalten Sie Überschriften, fette und kursive Wörter und Listen. Internetadressen werden von selbst zu Links. Die Vorschau zeigt, wie es aussieht.",
      "Ein Bild können Sie aufnehmen oder auswählen, zum Beispiel einen Lageplan. Beschreiben Sie kurz, was zu sehen ist. Bitte keine erkennbaren Personen, Kennzeichen oder Kundendaten zeigen.",
      "Alle bekommen eine Benachrichtigung ohne Inhalt. Nach einer Änderung nur, wenn Sie „Alle erneut benachrichtigen“ ankreuzen.",
      "Die Haken am Aushang zeigen, wie viele Personen ihn gesehen haben, zum Beispiel 14/20. Wer das war, zeigt MalerHub nicht.",
    ],
  },
  {
    id: "einladen",
    title: "Neue Person einladen oder neues Handy",
    permission: "invitations.create",
    lines: [
      "Unter „Team“ (am Handy unter „Mehr“) einen Einladungslink erzeugen und als QR-Code zeigen oder per WhatsApp schicken. Der Link gilt nur kurz und nur einmal.",
      "Bei einem neuen Handy einfach einen neuen Link für dieselbe Person erzeugen.",
    ],
    link: { href: "/team", label: "Zum Team" },
  },
  {
    id: "suchen",
    title: "Etwas suchen",
    lines: [
      "Unter „Suchen“ (am Handy unter „Mehr“) finden Sie Baustellen, Meldungen, Aushänge und Bereiche. Am Rechner geht die Suche auch mit Strg+K.",
    ],
    link: { href: "/suche", label: "Zur Suche" },
  },
  {
    id: "benachrichtigungen",
    title: "Benachrichtigungen kommen nicht an",
    lines: [
      "MalerHub muss auf dem Startbildschirm installiert sein. Unter „Dieses Gerät“ (am Handy unter „Mehr“) steht, wie das geht, und dort schalten Sie Benachrichtigungen ein. Beim ersten Öffnen fragt auch die Startseite danach.",
      "Unter „Mein Konto“ (am Handy unter „Mehr“) können Sie einzelne Themen abschalten.",
    ],
    link: { href: "/geraet", label: "Zu „Dieses Gerät“" },
  },
  {
    id: "anmelden",
    title: "Neues Handy oder abgemeldet",
    lines: [
      "Es gibt kein Passwort. Bitten Sie das Büro um einen neuen Einladungslink.",
      "Handy verloren? Unter „Mein Konto“ (am Handy unter „Mehr“) auf „Auf allen anderen Geräten abmelden“ tippen, oder das Büro anrufen.",
    ],
  },
  {
    id: "betrieb",
    title: "Name, Logo und Farbe des Betriebs ändern",
    permission: "branding.manage",
    lines: [
      "Unter „Erscheinungsbild“ (am Handy unter „Mehr“) stellen Sie Anzeigename, Symbol, Logo, Akzentfarbe und Kontaktdaten ein.",
      "Schon installierte Apps übernehmen Name und Symbol nicht immer sofort. Auf dem iPhone die App vom Home-Bildschirm entfernen und neu hinzufügen.",
    ],
    link: { href: "/verwaltung/betrieb", label: "Zum Erscheinungsbild" },
  },
  {
    id: "daten",
    title: "Was speichert MalerHub über mich?",
    lines: [
      "Unter „Mein Konto“ sehen Sie Ihre Daten und können sie als Datei herunterladen.",
      "MalerHub wertet nicht aus, wer wann was macht. Es gibt keine Standortverfolgung.",
    ],
    link: { href: "/konto", label: "Zu „Mein Konto“" },
  },
];

/** Hilfethemen für diese Person: nur eingeschaltete Module und passende Rechte. */
export function helpTopicsFor(ctx: Pick<TenantContext, "role">, modules: readonly string[]): HelpTopic[] {
  return TOPICS.filter(
    (t) => (!t.module || modules.includes(t.module)) && (!t.permission || can(ctx, t.permission)),
  );
}
