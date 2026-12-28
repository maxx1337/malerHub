import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = join(import.meta.dirname, "../.github/workflows");

// Ein Tag wie @v4 lässt sich nachträglich auf anderen Code setzen. Das Deployment verlässt sich auf das Ergebnis der
// CI (infra/scripts/release.sh), deshalb zählt nur eine feste Commit-SHA. Renovate aktualisiert sie samt Kommentar.
describe("GitHub-Workflows", () => {
  it.each(readdirSync(dir))("%s nutzt Actions nur mit fester Commit-SHA und Version", (file) => {
    const uses = readFileSync(join(dir, file), "utf8").match(/^.*\buses:.*$/gm) ?? [];
    const loose = uses.filter(
      (line) => !/uses: (\.\/\S+|[\w./-]+@[0-9a-f]{40} # v\d\S*)$/.test(line.trimEnd()),
    );
    expect(loose).toEqual([]);
  });

  it.each(readdirSync(dir))("%s setzt für alle Jobs nur Leserechte voraus", (file) => {
    expect(readFileSync(join(dir, file), "utf8")).toMatch(/^permissions:\n {2}contents: read\n(?! )/m);
  });
});
