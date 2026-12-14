/**
 * E-Mail-Versand hinter einer Schnittstelle. Ein Anbieter ist noch nicht gewählt (Kosten, AV-Vertrag):
 * Bis dahin gibt es nur `log` (schreibt Betreff und Empfängerzahl ins Log, nie Adressen oder Text).
 * Ein echter Anbieter wird hier als weitere Implementierung ergänzt (EU-Verarbeitung Pflicht).
 */
export interface MailMessage {
  to: string[];
  /** Ohne Personendaten (landet im Log). */
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export function createLogMailer(log: (line: string) => void = console.info): Mailer {
  return {
    async send(message) {
      log(`E-Mail (nur Log, kein Versand): „${message.subject}“ an ${message.to.length} Empfänger`);
    },
  };
}

/** Mailer laut `MAIL_TRANSPORT` (derzeit nur `log`). Neuer Anbieter: hier auswählen. */
export function mailer(): Mailer {
  return createLogMailer();
}

/** Für Tests: sammelt Nachrichten. */
export function createFakeMailer(): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return {
    sent,
    async send(message) {
      sent.push(message);
    },
  };
}
