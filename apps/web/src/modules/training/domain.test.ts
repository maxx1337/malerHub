import { describe, expect, it } from "vitest";
import {
  addMonths,
  assignInput,
  draftInput,
  gradeQuiz,
  intervalLabel,
  missingForPublish,
  nextDue,
  packageParts,
  retainUntil,
  signatureInput,
  talkCounts,
  toPublicQuestion,
  topicInput,
  trainingState,
} from "./domain";

const at = (iso: string) => new Date(iso);
const facts = (extra: Partial<Parameters<typeof trainingState>[0]> = {}) => ({
  dueOn: "2026-06-01",
  dueSetAt: at("2026-05-01T08:00:00Z"),
  intervalMonths: 12,
  lastSignedAt: null,
  open: null,
  talkHeld: false,
  ...extra,
});

describe("Fälligkeit", () => {
  it("Monate mit gekapptem Monatsende", () => {
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonths("2026-12-24", 12)).toBe("2027-12-24");
  });

  it("nach dem Nachweis gilt der Abstand, ein später gesetzter Termin geht vor", () => {
    expect(nextDue(facts())).toBe("2026-06-01");
    // 23:30 UTC ist in Berlin schon der nächste Tag.
    const lastSignedAt = at("2026-05-20T23:30:00Z");
    expect(nextDue(facts({ lastSignedAt }))).toBe("2027-05-21");
    expect(nextDue(facts({ lastSignedAt, dueSetAt: at("2026-05-22T08:00:00Z") }))).toBe("2026-06-01");
  });

  it("Stand: lernen, Gespräch, unterschreiben, gültig, 30 Tage vorher wieder offen", () => {
    expect(trainingState(facts(), "2026-01-01")).toBe("learn");
    expect(trainingState(facts({ open: { talkRequired: true } }), "2026-05-20")).toBe("talk");
    expect(trainingState(facts({ open: { talkRequired: true }, talkHeld: true }), "2026-05-20")).toBe("sign");
    expect(trainingState(facts({ open: { talkRequired: false } }), "2026-05-20")).toBe("sign");
    const signed = facts({ lastSignedAt: at("2026-05-20T08:00:00Z") });
    expect(trainingState(signed, "2027-04-19")).toBe("done");
    expect(trainingState(signed, "2027-04-20")).toBe("learn");
  });

  it("Gespräch zählt ein Jahr und nur nach dem letzten Nachweis", () => {
    expect(talkCounts("2026-01-10", null, "2026-12-24")).toBe(true);
    expect(talkCounts("2025-12-23", null, "2026-12-24")).toBe(false);
    expect(talkCounts("2026-01-10", at("2026-02-01T08:00:00Z"), "2026-12-24")).toBe(false);
  });

  it("Aufbewahrung bis Ende des dritten Jahres", () => {
    expect(retainUntil("2026-01-02")).toBe("2029-12-31");
  });

  it("Abstand in Worten", () => {
    expect([1, 6, 12].map(intervalLabel)).toEqual(["jeden Monat", "alle 6 Monate", "jedes Jahr"]);
  });
});

describe("Quiz", () => {
  const questions = [
    { text: "A", options: ["x", "y"], correct: [1], hint: "Weil y." },
    { text: "B", options: ["x", "y", "z"], correct: [0, 2], hint: "" },
  ];

  it("der Browser bekommt weder richtige Antworten noch Erklärungen", () => {
    expect(questions.map(toPublicQuestion)).toEqual([
      { text: "A", options: ["x", "y"], multiple: false },
      { text: "B", options: ["x", "y", "z"], multiple: true },
    ]);
  });

  it("bestanden nur, wenn alles stimmt; Teilantworten und zu viele Kreuze sind falsch", () => {
    expect(gradeQuiz(questions, [[1], [2, 0]])).toEqual([]);
    expect(gradeQuiz(questions, [[0], [0]])).toEqual([
      { index: 0, hint: "Weil y." },
      { index: 1, hint: "" },
    ]);
    expect(gradeQuiz(questions, [[1], [0, 1, 2]]).map((m) => m.index)).toEqual([1]);
    expect(gradeQuiz(questions, []).length).toBe(2);
  });
});

describe("Eingaben", () => {
  const topic = {
    title: "Leitern",
    intervalMonths: "12",
    hazardous: false,
    talkRequired: false,
    paperRequired: false,
    videoUrl: "",
  };

  it("Gefahrstoffe verlangen immer ein Gespräch, Videos nur mit https", () => {
    expect(topicInput.parse({ ...topic, hazardous: true }).talkRequired).toBe(true);
    expect(topicInput.parse(topic)).toMatchObject({
      talkRequired: false,
      videoUrl: null,
      intervalMonths: 12,
    });
    expect(topicInput.safeParse({ ...topic, videoUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(topicInput.safeParse({ ...topic, videoUrl: "http://example.test" }).success).toBe(false);
    expect(topicInput.safeParse({ ...topic, intervalMonths: "13" }).success).toBe(false);
  });

  it("Fragen: mindestens zwei Antworten, richtige Antwort muss es geben", () => {
    const parse = (q: object) => draftInput.safeParse({ kind: "quiz", body: "", questions: [q] }).success;
    const q = { text: "Frage", options: ["ja", "nein"], correct: [0], hint: "" };
    expect(parse(q)).toBe(true);
    expect(parse({ ...q, options: ["ja"] })).toBe(false);
    expect(parse({ ...q, correct: [] })).toBe(false);
    expect(parse({ ...q, correct: [2] })).toBe(false);
  });

  it("monatliche Unterweisung ist nach der Unterschrift gültig", () => {
    const f = facts({ intervalMonths: 1, lastSignedAt: at("2027-02-01T10:00:00Z") });
    expect(trainingState(f, "2027-02-01")).toBe("done");
    expect(trainingState(f, "2027-02-14")).toBe("learn");
  });

  it("eigener Abstand ist freiwillig", () => {
    const base = {
      topicId: crypto.randomUUID(),
      userIds: [crypto.randomUUID()],
      dueOn: "2026-12-24",
    };
    expect(assignInput.parse({ ...base, intervalMonths: "" }).intervalMonths).toBeNull();
    expect(assignInput.parse({ ...base, intervalMonths: "6" }).intervalMonths).toBe(6);
    expect(assignInput.safeParse({ ...base, userIds: [] }).success).toBe(false);
  });

  it("Unterschrift nur als PNG", () => {
    expect(signatureInput.safeParse({ kind: "confirmed" }).success).toBe(true);
    expect(signatureInput.safeParse({ kind: "drawn", png: "iVBORw0KGgoAAAAA" }).success).toBe(true);
    expect(signatureInput.safeParse({ kind: "drawn", png: "PHN2Zz48L3N2Zz4=" }).success).toBe(false);
  });

  it("Veröffentlichen: sagt, was fehlt", () => {
    const base = { body: "", questions: [], packageReady: false };
    expect(missingForPublish({ ...base, kind: "quiz" })).toEqual(["Lerntext", "mindestens eine Quizfrage"]);
    expect(missingForPublish({ ...base, kind: "scorm" })).toEqual(["Inhalt in Stichworten", "Lernpaket"]);
    expect(missingForPublish({ ...base, kind: "scorm", body: "x", packageReady: true })).toEqual([]);
  });

  it("Upload in Teilen von 4 MB", () => {
    expect([1, 4 * 1024 * 1024, 4 * 1024 * 1024 + 1].map(packageParts)).toEqual([1, 1, 2]);
  });
});
