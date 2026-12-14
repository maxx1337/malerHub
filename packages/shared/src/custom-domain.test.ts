import { describe, expect, it } from "vitest";
import { domainVerificationRecord, normalizeCustomDomain } from "./custom-domain";

describe("eigene Adresse", () => {
  it("normalisiert gültige Hostnamen", () => {
    expect(normalizeCustomDomain(" App.Betrieb-Muster.DE. ")).toBe("app.betrieb-muster.de");
    expect(normalizeCustomDomain("xn--mler-loa.de")).toBe("xn--mler-loa.de");
  });

  it("lehnt Unsinn, Ports, Schema, IPs, Wildcards und einzelne Labels ab", () => {
    for (const bad of [
      "",
      "localhost",
      "app.betrieb.de:443",
      "https://app.betrieb.de",
      "app.betrieb.de/pfad",
      "192.168.0.1",
      "*.betrieb.de",
      "-app.betrieb.de",
      "app..de",
      `${"a".repeat(64)}.de`,
    ]) {
      expect(normalizeCustomDomain(bad), bad).toBeNull();
    }
  });

  it("TXT-Eintrag liegt unter _malerhub-verify", () => {
    expect(domainVerificationRecord("app.betrieb.de")).toBe("_malerhub-verify.app.betrieb.de");
  });
});
