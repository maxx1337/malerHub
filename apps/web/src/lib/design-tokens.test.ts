import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCENT_SURFACES, contrast, DEFAULT_ACCENTS } from "./brand-accent";
import { BG } from "./theme";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
/** Farb-Tokens aus dem Block hinter `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}
const light = tokens(":root");
const dark = tokens(':root[data-theme="dark"]');

const SURFACES = ["bg", "surface", "sidebar", "surface-2"];
const STATUS = ["danger", "success", "warning", "info", "state-ok", "state-wait", "state-locked"];

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("Design-Tokens %s", (mode, t) => {
  const ratio = (a: string, b: string) => contrast(t[a] ?? "", t[b] ?? "");

  it("Text mindestens 4,5:1", () => {
    const weak = [
      ...["fg", "muted", "accent"].flatMap((c) => SURFACES.map((s) => [c, s])),
      ...["fg", "accent"].map((c) => [c, "accent-subtle"]),
      ...STATUS.flatMap((c) => [
        [c, `${c}-subtle`],
        [c, "surface"],
        [c, "bg"],
        ["fg", `${c}-subtle`],
      ]),
      ...["avatar-1", "avatar-2", "avatar-3"].map((c) => [c, `${c}-subtle`]),
      ["on-accent", "accent"],
      ["on-accent", "accent-hover"],
    ].filter(([a = "", b = ""]) => !(ratio(a, b) >= 4.5));
    expect(weak).toEqual([]);
  });

  it("Ränder von Eingaben mindestens 3:1", () => {
    for (const s of ["bg", "surface"]) expect(ratio("line-strong", s)).toBeGreaterThanOrEqual(3);
  });

  it("Kopien in Statusleiste und Farbableitung stimmen", () => {
    expect(BG[mode]).toBe(t.bg);
    expect(DEFAULT_ACCENTS[mode]).toBe(t.accent);
    for (const [name, value] of Object.entries(ACCENT_SURFACES[mode])) expect(t[name]).toBe(value);
  });
});

it("Dunkel nach System und fest gewählt sind gleich", () => {
  expect(tokens(':root:not([data-theme="light"])')).toEqual(dark);
  expect(Object.keys(dark).length).toBeGreaterThan(30);
});

it("Seite ohne Netz nutzt dieselben Farben", () => {
  const html = readFileSync(new URL("../../public/offline.html", import.meta.url), "utf8");
  const [hell, dunkel] = [...html.matchAll(/:root \{([^}]*)\}/g)].map((m) =>
    Object.fromEntries([...(m[1] ?? "").matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((v) => [v[1], v[2]])),
  );
  const of = (t: Record<string, string>) => ({
    bg: t.bg,
    fg: t.fg,
    muted: t.muted,
    line: t["line-strong"],
    accent: t.accent,
    "on-accent": t["on-accent"],
    subtle: t["info-subtle"],
  });
  expect(hell).toEqual(of(light));
  expect(dunkel).toEqual(of(dark));
});
