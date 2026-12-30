import { afterEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "./rate-limit";
import { cleanTranscript, MAX_AUDIO_BYTES } from "./transcription";
import { handleTranscription } from "./transcription-request";

vi.mock("server-only", () => ({}));

const config = { url: "https://stt.example.test/v1/audio/transcriptions", model: "m", apiKey: "geheim" };
const request = (body: Uint8Array, type = "audio/webm;codecs=opus") =>
  new Request("https://app.example.test/api/meldungen/sprache", {
    method: "POST",
    headers: { "content-type": type },
    body: body as BodyInit,
  });
const answer = (text: string) => vi.fn<typeof fetch>(async () => Response.json({ text }));

afterEach(() => vi.restoreAllMocks());

describe("Spracheingabe: Schnittstelle", () => {
  it("schickt die Aufnahme an das Modell und gibt nur den Text zurück", async () => {
    const send = answer("  Zwei Eimer weiße Farbe. ");
    const response = await handleTranscription(request(new Uint8Array([1, 2, 3])), "u1", config, { send });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ text: "Zwei Eimer weiße Farbe." });
    const [url, init] = send.mock.calls[0] ?? [];
    expect(url).toBe(config.url);
    expect(init?.headers).toEqual({ Authorization: "Bearer geheim" });
    const form = init?.body as FormData;
    expect(form.get("model")).toBe("m");
    expect(form.get("language")).toBe("de");
    expect((form.get("file") as File).name).toBe("aufnahme.webm");
  });

  it.each([
    ["kein Audio", request(new Uint8Array([1]), "text/plain"), 415],
    ["leer", request(new Uint8Array()), 400],
    ["zu groß", request(new Uint8Array(MAX_AUDIO_BYTES + 1)), 413],
  ])("lehnt ab: %s", async (_name, input, status) => {
    const send = answer("x");
    expect((await handleTranscription(input, "u1", config, { send })).status).toBe(status);
    expect(send).not.toHaveBeenCalled();
  });

  it("begrenzt die Aufnahmen je Person", async () => {
    const limit = createRateLimiter({ max: 1, windowMs: 60_000 });
    const send = answer("x");
    const call = (user: string) =>
      handleTranscription(request(new Uint8Array([1])), user, config, { send, limit });

    expect((await call("u1")).status).toBe(200);
    const blocked = await call("u1");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect((await call("u2")).status).toBe(200);
  });

  it("meldet Fehler des Dienstes ohne Inhalte ins Log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn<typeof fetch>(async () => new Response("Kunde Mustermann", { status: 500 }));
    const response = await handleTranscription(request(new Uint8Array([1])), "u1", config, { send });

    expect(response.status).toBe(502);
    expect(JSON.stringify(log.mock.calls)).not.toContain("Mustermann");
  });

  it("wertet erfundene Abspann-Zeilen bei Stille als nichts gehört", () => {
    expect(cleanTranscript("Untertitelung des ZDF, 2020")).toBe("");
    expect(cleanTranscript("Untertitel der Amara.org-Community")).toBe("");
    expect(cleanTranscript("Vielen Dank fürs Zuschauen!")).toBe("");
    expect(cleanTranscript("Die Untertitel am Schild fehlen.")).toBe("Die Untertitel am Schild fehlen.");
  });
});
