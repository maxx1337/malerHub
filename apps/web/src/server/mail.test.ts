import type { AddressInfo } from "node:net";
import { SMTPServer } from "smtp-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLogMailer, createSmtpMailer, MailError, mailer } from "./mail";

interface Received {
  from: string;
  to: string[];
  user: string | undefined;
  raw: string;
}

// Lokaler Test-SMTP-Server (ohne TLS; der Mailer erlaubt das nur für localhost).
const received: Received[] = [];
let server: SMTPServer;
let port: number;

beforeAll(async () => {
  server = new SMTPServer({
    disabledCommands: ["STARTTLS"],
    allowInsecureAuth: true,
    logger: false,
    onAuth(auth, _session, callback) {
      if (auth.username === "app" && auth.password === "geheim") return callback(null, { user: "app" });
      return callback(new Error("Anmeldung abgelehnt"));
    },
    onRcptTo(address, _session, callback) {
      if (address.address.startsWith("abgelehnt")) {
        return callback(new Error(`Empfänger ${address.address} unbekannt`));
      }
      return callback();
    },
    onData(stream, session, callback) {
      const chunks: Buffer[] = [];
      stream.on("data", (c: Buffer) => chunks.push(c));
      stream.on("end", () => {
        received.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "",
          to: session.envelope.rcptTo.map((r) => r.address),
          user: session.user as string | undefined,
          raw: Buffer.concat(chunks).toString("utf8"),
        });
        callback();
      });
    },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const config = () => ({
  host: "127.0.0.1",
  port,
  user: "app",
  password: "geheim",
  from: "MalerHub <noreply@example.test>",
  allowPlaintext: true,
});

describe("SMTP-Mailer", () => {
  it("sendet mit Anmeldung, Absender, Betreff und Text", async () => {
    received.length = 0;
    await createSmtpMailer(config()).send({
      to: ["buero@example.test"],
      subject: "Führerscheinkontrolle: 2 überfällig",
      text: "Bitte in der App ansehen.",
    });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      from: "noreply@example.test",
      to: ["buero@example.test"],
      user: "app",
    });
    expect(received[0]?.raw).toContain("Bitte in der App ansehen.");
  });

  it("wirft bei Fehlern nur den Code, nie Adressen oder Serverantworten", async () => {
    const send = createSmtpMailer(config()).send({
      to: ["abgelehnt-person@example.test"],
      subject: "Test",
      text: "Test",
    });
    await expect(send).rejects.toBeInstanceOf(MailError);
    await send.catch((error: MailError) => {
      expect(error.code).toBe("EENVELOPE");
      expect(error.message).not.toContain("@");
    });

    const wrongLogin = createSmtpMailer({ ...config(), password: "falsch" }).send({
      to: ["buero@example.test"],
      subject: "Test",
      text: "Test",
    });
    await expect(wrongLogin).rejects.toMatchObject({ name: "MailError", code: "EAUTH" });
  });

  it("verlangt TLS bei entfernten Servern (kein Klartext)", async () => {
    // Testserver bietet kein STARTTLS an: ohne ausdrückliche Freigabe kein Versand.
    const send = createSmtpMailer({ ...config(), allowPlaintext: undefined }).send({
      to: ["buero@example.test"],
      subject: "Test",
      text: "Test",
    });
    await expect(send).rejects.toMatchObject({ name: "MailError", code: "ETLS" });
  });

  it("sendet nichts ohne Empfänger", async () => {
    received.length = 0;
    await createSmtpMailer(config()).send({ to: [], subject: "Test", text: "Test" });
    expect(received).toHaveLength(0);
  });
});

describe("mailer()", () => {
  it("nutzt ohne Konfiguration den Log-Adapter, der keine Adressen loggt", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await mailer({ MAIL_TRANSPORT: "log", SMTP_PORT: 587 }).send({
      to: ["buero@example.test"],
      subject: "Betreff",
      text: "Text",
    });
    expect(info).toHaveBeenCalledWith(expect.stringContaining("an 1 Empfänger"));
    expect(JSON.stringify(info.mock.calls)).not.toContain("@");
    info.mockRestore();
  });

  it("nutzt SMTP laut Env", async () => {
    received.length = 0;
    await mailer({
      MAIL_TRANSPORT: "smtp",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: port,
      SMTP_USER: "app",
      SMTP_PASSWORD: "geheim",
      MAIL_FROM: "noreply@example.test",
    }).send({ to: ["buero@example.test"], subject: "Betreff", text: "Text" });
    expect(received).toHaveLength(1);
  });

  it("Log-Adapter nennt nur Betreff und Anzahl", async () => {
    const lines: string[] = [];
    await createLogMailer((l) => lines.push(l)).send({
      to: ["a@example.test", "b@example.test"],
      subject: "S",
      text: "T",
    });
    expect(lines).toEqual(["E-Mail (nur Log, kein Versand): „S“ an 2 Empfänger"]);
  });
});
