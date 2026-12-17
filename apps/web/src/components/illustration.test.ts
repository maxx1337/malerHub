import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Illustration } from "./illustration";
import { EmptyState } from "./ui";

describe("EmptyState mit Illustration", () => {
  const html = renderToStaticMarkup(
    createElement(EmptyState, {
      title: "Nichts zu tun",
      illustration: createElement(Illustration, { name: "empty-first-use" }),
    }),
  );

  it("zeigt das Bild als dekorativ (leerer Alt-Text) mit fester Größe", () => {
    expect(html).toMatch(/<img[^>]*\balt=""/);
    expect(html).toMatch(/<img[^>]*\bwidth="800"/);
    expect(html).toMatch(/<img[^>]*\bheight="600"/);
  });

  it("lädt die vorbereiteten WebP-Dateien (800 und 1600 px)", () => {
    expect(html).toContain("/illustrations/empty-first-use-800.webp");
    expect(html).toContain("/illustrations/empty-first-use-1600.webp");
  });

  it("zeigt ohne Illustration kein Bild", () => {
    const plain = renderToStaticMarkup(createElement(EmptyState, { title: "Keine Aushänge" }));
    expect(plain).not.toContain("<img");
  });
});

describe("Illustration onboarding-install", () => {
  it("nutzt 600 und 1200 px breite Dateien", () => {
    const html = renderToStaticMarkup(createElement(Illustration, { name: "onboarding-install" }));
    expect(html).toContain("/illustrations/onboarding-install-600.webp");
    expect(html).toContain("/illustrations/onboarding-install-1200.webp");
    expect(html).toMatch(/\balt=""/);
  });
});
