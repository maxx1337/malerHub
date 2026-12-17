import { describe, expect, it } from "vitest";
import { devEnv, parseDevArgs } from "./dev-args";

describe("parseDevArgs", () => {
  it("ohne Schalter: nur DB und App", () => {
    expect(parseDevArgs([])).toEqual({ sync: false, demo: false });
  });

  it("erkennt --sync und --demo, auch hinter --", () => {
    expect(parseDevArgs(["--", "--demo", "--sync"])).toEqual({ sync: true, demo: true });
  });

  it("lehnt unbekannte Schalter ab (Tippfehler sollen auffallen)", () => {
    expect(parseDevArgs(["--snyc"])).toEqual({ error: expect.stringContaining("--snyc") });
  });
});

describe("devEnv", () => {
  it("--demo lädt Demo-Daten im DB-Server", () => {
    expect(devEnv({ sync: false, demo: true })).toEqual({ db: { PGLITE_DEMO: "1" }, web: {} });
  });

  it("--sync schaltet Jobs ein, damit Importe übernommen werden", () => {
    expect(devEnv({ sync: true, demo: false })).toEqual({ db: {}, web: { JOBS_ENABLED: "true" } });
  });
});
