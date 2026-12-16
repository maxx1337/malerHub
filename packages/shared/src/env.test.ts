import { describe, expect, it } from "vitest";
import { parseServerEnv, parseSyncWinworkerEnv } from "./env";

describe("parseServerEnv", () => {
  it("akzeptiert gültige Werte und setzt Defaults", () => {
    const env = parseServerEnv({ DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db" });
    expect(env.DATABASE_POOL_MAX).toBe(10);
    expect(env.NODE_ENV).toBe("development");
  });

  it("nennt fehlende Variablen, ohne Werte preiszugeben", () => {
    expect(() => parseServerEnv({ DATABASE_URL: "geheim-kein-url" })).toThrowError(/DATABASE_URL/);
    try {
      parseServerEnv({ DATABASE_URL: "geheim-kein-url" });
    } catch (e) {
      expect(String(e)).not.toContain("geheim");
    }
  });

  it("Fotospeicher: lokal als Standard, S3 nur vollständig; Jobs nur in Produktion standardmäßig an", () => {
    const url = "postgres://u:p@127.0.0.1:5432/db";
    const env = parseServerEnv({ DATABASE_URL: url });
    expect(env.STORAGE_DRIVER).toBe("local");
    expect(env.JOBS_ENABLED).toBe(false);
    expect(parseServerEnv({ DATABASE_URL: url, JOBS_ENABLED: "true" }).JOBS_ENABLED).toBe(true);
    expect(() => parseServerEnv({ DATABASE_URL: url, STORAGE_DRIVER: "s3" })).toThrowError(/S3_BUCKET/);
  });

  it("Betreiber-Oberfläche: optional, eigener Host, in Produktion https", () => {
    const url = "postgres://u:p@127.0.0.1:5432/db";
    expect(parseServerEnv({ DATABASE_URL: url }).OPERATOR_URL).toBeUndefined();
    expect(
      parseServerEnv({ DATABASE_URL: url, OPERATOR_URL: "http://betreiber.localhost:3000" }).OPERATOR_URL,
    ).toBe("http://betreiber.localhost:3000");
    expect(() => parseServerEnv({ DATABASE_URL: url, OPERATOR_URL: "http://localhost:3000/x" })).toThrowError(
      /OPERATOR_URL/,
    );
    const prod = {
      DATABASE_URL: url,
      NODE_ENV: "production",
      APP_URL: "https://app.example.de",
      BETTER_AUTH_SECRET: "x".repeat(32),
    };
    expect(() => parseServerEnv({ ...prod, OPERATOR_URL: "http://betreiber.example.de" })).toThrowError(
      /OPERATOR_URL/,
    );
    expect(parseServerEnv({ ...prod, OPERATOR_URL: "https://betreiber.example.de" }).OPERATOR_URL).toBe(
      "https://betreiber.example.de",
    );
  });

  it("E-Mail: log als Standard, SMTP nur mit Host/Absender, Benutzer und Passwort nur zusammen", () => {
    const url = "postgres://u:p@127.0.0.1:5432/db";
    expect(parseServerEnv({ DATABASE_URL: url }).MAIL_TRANSPORT).toBe("log");
    expect(() => parseServerEnv({ DATABASE_URL: url, MAIL_TRANSPORT: "smtp" })).toThrowError(
      /SMTP_HOST, MAIL_FROM/,
    );
    const smtp = {
      DATABASE_URL: url,
      MAIL_TRANSPORT: "smtp",
      SMTP_HOST: "smtp.example.test",
      MAIL_FROM: "a@example.test",
    };
    expect(parseServerEnv(smtp).SMTP_PORT).toBe(587);
    expect(() => parseServerEnv({ ...smtp, SMTP_USER: "u" })).toThrowError(/SMTP_USER/);
    expect(parseServerEnv({ ...smtp, SMTP_USER: "u", SMTP_PASSWORD: "p", SMTP_PORT: "465" }).SMTP_PORT).toBe(
      465,
    );
  });

  it("verlangt BETTER_AUTH_SECRET nur in Produktion", () => {
    const url = "postgres://u:p@127.0.0.1:5432/db";
    expect(parseServerEnv({ DATABASE_URL: url }).BETTER_AUTH_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(() => parseServerEnv({ DATABASE_URL: url, NODE_ENV: "production" })).toThrowError(
      /BETTER_AUTH_SECRET/,
    );
    expect(() => parseServerEnv({ DATABASE_URL: url, BETTER_AUTH_SECRET: "zu-kurz" })).toThrowError(
      /BETTER_AUTH_SECRET/,
    );
  });
});

describe("Job-Überwachung", () => {
  const url = "postgres://u:p@127.0.0.1:5432/db";
  const kuma = "https://kuma.example.test/api/push/geheim1?status=up&msg=OK";

  it("ist optional; JOB_PING_URLS ergibt eine URL je Job", () => {
    const env = parseServerEnv({ DATABASE_URL: url });
    expect(env.JOB_PING_URLS).toBeUndefined();
    expect(env.ALERT_WEBHOOK_URL).toBeUndefined();
    expect(
      parseServerEnv({
        DATABASE_URL: url,
        JOB_PING_URLS: `cleanup-daily=${kuma},\n reports-tick=http://localhost:3001/ping/x`,
        ALERT_WEBHOOK_URL: "https://ntfy.example.test/malerhub",
      }),
    ).toMatchObject({
      JOB_PING_URLS: { "cleanup-daily": kuma, "reports-tick": "http://localhost:3001/ping/x" },
      ALERT_WEBHOOK_URL: "https://ntfy.example.test/malerhub",
    });
  });

  it("lehnt kaputte Einträge ab, ohne Werte preiszugeben", () => {
    for (const value of [
      kuma,
      "cleanup-daily=kein-url-geheim1",
      "cleanup-daily=http://kuma.example.test/geheim1",
      `Cleanup=${kuma}`,
      `cleanup-daily=${kuma},cleanup-daily=${kuma}`,
    ]) {
      expect(() => parseServerEnv({ DATABASE_URL: url, JOB_PING_URLS: value })).toThrowError(
        /^Ungültige oder fehlende Umgebungsvariablen: JOB_PING_URLS$/,
      );
    }
    expect(() => parseServerEnv({ DATABASE_URL: url, ALERT_WEBHOOK_URL: "geheim1" })).toThrowError(
      /^Ungültige oder fehlende Umgebungsvariablen: ALERT_WEBHOOK_URL$/,
    );
  });
});

describe("VAPID (Web Push)", () => {
  const url = "postgres://u:p@127.0.0.1:5432/db";
  const keys = {
    VAPID_PUBLIC_KEY: "B".repeat(87),
    VAPID_PRIVATE_KEY: "p".repeat(43),
    VAPID_SUBJECT: "mailto:betrieb@example.test",
  };

  it("ist optional, aber nur vollständig gültig", () => {
    expect(parseServerEnv({ DATABASE_URL: url }).VAPID_PUBLIC_KEY).toBeUndefined();
    expect(parseServerEnv({ DATABASE_URL: url, ...keys }).VAPID_SUBJECT).toBe(keys.VAPID_SUBJECT);
    expect(() => parseServerEnv({ DATABASE_URL: url, VAPID_PUBLIC_KEY: keys.VAPID_PUBLIC_KEY })).toThrowError(
      /VAPID_PUBLIC_KEY/,
    );
    expect(() => parseServerEnv({ DATABASE_URL: url, ...keys, VAPID_SUBJECT: "http://x" })).toThrowError(
      /VAPID_SUBJECT/,
    );
  });
});

describe("parseSyncWinworkerEnv", () => {
  it("Standard ist die Mock-Quelle ohne Zugangsdaten", () => {
    const env = parseSyncWinworkerEnv({});
    expect(env.WINWORKER_SOURCE).toBe("mock");
    expect(env.SYNC_INTERVAL_MINUTES).toBe(30);
    expect(env.WINWORKER_SQL_TRUST_SERVER_CERT).toBe(false);
  });

  it("verlangt bei mssql die Verbindungsdaten", () => {
    expect(() => parseSyncWinworkerEnv({ WINWORKER_SOURCE: "mssql" })).toThrowError(
      /WINWORKER_SQL_SERVER, WINWORKER_SQL_DATABASE, WINWORKER_SQL_USER, WINWORKER_SQL_PASSWORD/,
    );
  });

  it("sendet Mock-Daten nie an eine echte App", () => {
    expect(() =>
      parseSyncWinworkerEnv({
        MALERHUB_IMPORT_URL: "https://app.example.test",
        MALERHUB_IMPORT_API_KEY: `mh_imp_${"k".repeat(43)}`,
      }),
    ).toThrowError(/WINWORKER_SOURCE/);
  });

  it("behandelt leere Werte als nicht gesetzt und wirft bei kaputter URL nur den Namen", () => {
    expect(
      parseSyncWinworkerEnv({ WINWORKER_SQL_INSTANCE: "", SYNC_INTERVAL_MINUTES: "" }).SYNC_INTERVAL_MINUTES,
    ).toBe(30);
    expect(() => parseSyncWinworkerEnv({ MALERHUB_IMPORT_URL: "app.example.test" })).toThrowError(
      /^Ungültige oder fehlende Umgebungsvariablen: MALERHUB_IMPORT_URL/,
    );
  });

  it("erlaubt HTTP nur für localhost", () => {
    expect(() =>
      parseSyncWinworkerEnv({ WINWORKER_SOURCE: "mssql", MALERHUB_IMPORT_URL: "http://app.example.test" }),
    ).toThrowError(/MALERHUB_IMPORT_URL/);
    expect(parseSyncWinworkerEnv({ MALERHUB_IMPORT_URL: "http://localhost:3000" }).MALERHUB_IMPORT_URL).toBe(
      "http://localhost:3000",
    );
  });

  it("verlangt in Produktion APP_URL mit https (localhost ausgenommen)", () => {
    const base = {
      DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: "x".repeat(32),
    };
    expect(() => parseServerEnv(base)).toThrowError(/APP_URL/);
    expect(() => parseServerEnv({ ...base, APP_URL: "http://app.example.test" })).toThrowError(/APP_URL/);
    expect(parseServerEnv({ ...base, APP_URL: "https://app.example.test" }).APP_URL).toBe(
      "https://app.example.test",
    );
    expect(parseServerEnv({ ...base, APP_URL: "http://localhost:3100" }).APP_URL).toBe(
      "http://localhost:3100",
    );
    expect(parseServerEnv({ DATABASE_URL: base.DATABASE_URL }).APP_URL).toBe("http://localhost:3000");
  });

  it("prüft DATA_ENCRYPTION_KEY auf 32 Byte", () => {
    const url = "postgres://u:p@127.0.0.1:5432/db";
    const ok = Buffer.alloc(32, 1).toString("base64");
    expect(parseServerEnv({ DATABASE_URL: url, DATA_ENCRYPTION_KEY: ok }).DATA_ENCRYPTION_KEY).toBe(ok);
    expect(() =>
      parseServerEnv({ DATABASE_URL: url, DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }),
    ).toThrowError(/DATA_ENCRYPTION_KEY/);
  });
});
