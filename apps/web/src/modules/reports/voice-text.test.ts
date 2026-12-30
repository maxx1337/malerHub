import { describe, expect, it } from "vitest";
import { appendTranscript, excessLength } from "./voice-text";

describe("Spracheingabe: Text anhängen", () => {
  it("hängt mit Leerzeichen an und überschreibt nie", () => {
    expect(appendTranscript("", "Farbe fehlt.")).toBe("Farbe fehlt.");
    expect(appendTranscript("Im Flur", "fehlt Farbe.")).toBe("Im Flur fehlt Farbe.");
    expect(appendTranscript("Im Flur\n", "Farbe")).toBe("Im Flur\nFarbe");
  });

  it("zählt, wie viele Zeichen zu viel sind", () => {
    expect(excessLength("1234", "5678", 10)).toBe(0);
    expect(excessLength("12345", "678901", 10)).toBe(2);
  });
});
