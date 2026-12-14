import type { ServerEnv } from "@malerhub/shared/env";
import { createTransport } from "nodemailer";

/**
 * E-Mail-Versand hinter einer Schnittstelle (ADR 0020):
 * - `log`: schreibt Betreff und Empfängerzahl ins Log (nie Adressen oder Text), kein Versand.
 * - `smtp`: Standard-SMTP-Server des Betreibers (Env `SMTP_*`, Anbieter mit EU-Verarbeitung und AV-Vertrag).
 * Ein eigener SMTP-Server pro Betrieb ist als Erweiterung vorgesehen (ADR 0020), noch nicht umgesetzt.
 */
export interface MailMessage {
  /** Alle Empfänger sehen einander: für Rundmails einzeln senden. */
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

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  password?: string;
  /** Absender, z. B. `MalerHub <noreply@example.de>`. */
  from: string;
  /** Nur für lokale Testserver: Versand ohne TLS erlauben. */
  allowPlaintext?: boolean;
}

/** Fehler ohne Inhalt: Meldungen von SMTP-Servern enthalten oft Empfängeradressen. */
export class MailError extends Error {
  override name = "MailError";
  constructor(readonly code: string) {
    super(`E-Mail-Versand fehlgeschlagen (${code})`);
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function createSmtpMailer(config: SmtpConfig): Mailer {
  const implicitTls = config.port === 465;
  const transport = createTransport({
    host: config.host,
    port: config.port,
    secure: implicitTls,
    // STARTTLS ist Pflicht; ohne TLS nur zu einem lokalen Testserver.
    requireTLS: !implicitTls && !config.allowPlaintext,
    tls: { minVersion: "TLSv1.2" },
    auth: config.user ? { user: config.user, pass: config.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    // Kein Protokoll-Log: enthielte Adressen und Text.
    logger: false,
    debug: false,
  });
  return {
    async send(message) {
      if (message.to.length === 0) return;
      try {
        await transport.sendMail({
          from: config.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
        });
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        throw new MailError(typeof code === "string" ? code : "unbekannt");
      }
    },
  };
}

/** Mailer laut `MAIL_TRANSPORT` (Standard `log`). */
export function mailer(
  env: Pick<
    ServerEnv,
    "MAIL_TRANSPORT" | "SMTP_HOST" | "SMTP_PORT" | "SMTP_USER" | "SMTP_PASSWORD" | "MAIL_FROM"
  >,
): Mailer {
  if (env.MAIL_TRANSPORT !== "smtp") return createLogMailer();
  if (!env.SMTP_HOST || !env.MAIL_FROM) throw new Error("SMTP_HOST und MAIL_FROM fehlen");
  return createSmtpMailer({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
    from: env.MAIL_FROM,
    allowPlaintext: LOCAL_HOSTS.has(env.SMTP_HOST),
  });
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
