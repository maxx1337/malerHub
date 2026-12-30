import { describe, expect, it } from "vitest";
import { DEV_DATA_ENCRYPTION_KEY } from "../packages/shared/src/photo-crypto";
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
  const key = { DATA_ENCRYPTION_KEY: DEV_DATA_ENCRYPTION_KEY };

  it("--demo lädt Demo-Daten im DB-Server", () => {
    expect(devEnv({ sync: false, demo: true })).toEqual({ db: { ...key, PGLITE_DEMO: "1" }, web: key });
  });

  it("--sync schaltet Jobs ein, damit Importe übernommen werden", () => {
    expect(devEnv({ sync: true, demo: false })).toEqual({ db: key, web: { ...key, JOBS_ENABLED: "true" } });
  });

  it("ein eigener DATA_ENCRYPTION_KEY gilt für DB-Server und App", () => {
    const own = { DATA_ENCRYPTION_KEY: "eigener" };
    expect(devEnv({ sync: false, demo: false }, own)).toEqual({ db: own, web: own });
  });
});
