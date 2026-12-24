import { describe, expect, it } from "vitest";
import { pendingText } from "./pending-text";

describe("Hinweis auf Wartendes", () => {
  it.each([
    [1, 1, 0, "1 Meldung wartet"],
    [2, 2, 0, "2 Meldungen warten"],
    [1, 0, 0, "1 Foto wartet"],
    [3, 2, 0, "2 Meldungen und 1 Foto warten"],
    [1, 0, 1, "1 Aushang wartet"],
    [4, 1, 2, "1 Meldung, 2 Aushänge und 1 Foto warten"],
  ])("%i Einträge, davon %i Meldungen und %i Aushänge: %s", (total, reports, announcements, text) => {
    expect(pendingText({ total, reports, announcements })).toBe(text);
  });
});
