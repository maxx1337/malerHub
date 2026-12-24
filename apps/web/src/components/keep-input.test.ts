import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Ohne Eingaben, die verloren gehen könnten: verstecktes Feld bzw. selbst gehaltener Zustand. */
const EXEMPT = ["app/betreiber/run-now.tsx", "modules/reports/components/status-button.tsx"];

/** Eigene Prüfung vor dem Absenden, sendet ebenfalls selbst. */
const OWN_SUBMIT = [
  "app/team/create-user-form.tsx",
  // Mit neuem Bild eigener Upload, sonst `keepInput`.
  "modules/announcements/components/announcement-form.tsx",
];

describe("Formulare mit useActionState behalten die Eingaben nach einem Fehler", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((f) => f.replaceAll(path.sep, "/"))
    .filter((f) => f.endsWith(".tsx"))
    .filter((f) => readFileSync(path.join(SRC, f), "utf8").includes("useActionState"));

  it("findet die Formulare", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("jedes `<form action=…>` sendet über `keepInput`", () => {
    const missing = files
      .filter((f) => !EXEMPT.includes(f) && !OWN_SUBMIT.includes(f))
      .filter((f) => {
        const source = readFileSync(path.join(SRC, f), "utf8");
        const forms = source.match(/<form\b/g)?.length ?? 0;
        const kept = source.match(/onSubmit=\{keepInput\(/g)?.length ?? 0;
        return forms !== kept;
      });
    expect(missing).toEqual([]);
  });
});
