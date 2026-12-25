import { describe, expect, it } from "vitest";
import { draftInput, missingForPublish, topicInput } from "./domain";
import { FREE_PACKAGE_IDS, freePackages } from "./free-packages";
import { TOPIC_TEMPLATES, templateForTitle } from "./templates";

describe("Standardthemen", () => {
  it("haben eindeutige Kennungen und Namen", () => {
    expect(new Set(TOPIC_TEMPLATES.map((t) => t.id)).size).toBe(TOPIC_TEMPLATES.length);
    expect(new Set(TOPIC_TEMPLATES.map((t) => t.title.toLowerCase())).size).toBe(TOPIC_TEMPLATES.length);
  });

  it.each(TOPIC_TEMPLATES.map((t) => [t.title, t] as const))(
    "%s: hält die Grenzen des Editors ein und ließe sich veröffentlichen",
    (_, t) => {
      const input = { kind: "quiz", body: t.body, questions: t.questions };
      // Unverändert: nichts abgeschnitten, umsortiert oder doppelt.
      expect(draftInput.parse(input)).toEqual(input);
      expect(
        topicInput.safeParse({
          title: t.title,
          intervalMonths: 12,
          hazardous: t.hazardous,
          talkRequired: true,
          paperRequired: false,
          videoUrl: "",
        }).success,
      ).toBe(true);
      expect(missingForPublish({ ...t, kind: "quiz", packageReady: false })).toEqual([]);
      expect(t.questions.length).toBeGreaterThanOrEqual(3);
      for (const q of t.questions) {
        expect(q.hint, q.text).not.toBe("");
        expect(new Set(q.options).size, q.text).toBe(q.options.length);
        // Mehrere richtige Antworten sind angekündigt, einzelne nicht.
        expect(q.text.includes("Mehrere Antworten sind richtig"), q.text).toBe(q.correct.length > 1);
      }
    },
  );

  it("die richtige Antwort steht nicht immer an derselben Stelle", () => {
    const single = TOPIC_TEMPLATES.flatMap((t) => t.questions).filter((q) => q.correct.length === 1);
    for (const place of [0, 1, 2]) {
      expect(single.filter((q) => q.correct[0] === place).length).toBeLessThan(single.length * 0.6);
    }
  });

  it("erkennt ein Thema am Namen, egal wie geschrieben", () => {
    expect(templateForTitle("  leitern  und TRITTE ")?.id).toBe("leitern");
    expect(templateForTitle("Leitern bei uns")).toBeUndefined();
  });

  it("jedes kostenlose Paket gehört zu einem Thema und liegt beim Anbieter", () => {
    const used = new Set(TOPIC_TEMPLATES.flatMap((t) => t.packages));
    expect([...used].sort()).toEqual([...FREE_PACKAGE_IDS].sort());
    for (const p of freePackages(FREE_PACKAGE_IDS)) {
      expect(p.url).toMatch(/^https:\/\/lernportal\.bgrci\.de\/goto\.php\/file\/\d+$/);
    }
  });
});
