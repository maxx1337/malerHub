import { describe, expect, it } from "vitest";
import { pendingText } from "./pending-text";

describe("Hinweis auf Wartendes", () => {
  it.each([
    [1, 1, "1 Meldung wartet"],
    [2, 2, "2 Meldungen warten"],
    [1, 0, "1 Foto wartet"],
    [3, 2, "2 Meldungen und 1 Foto warten"],
  ])("%i Einträge, davon %i Meldungen: %s", (total, reports, text) => {
    expect(pendingText({ total, reports })).toBe(text);
  });
});
