import { CircleCheck } from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FilterTabs } from "./filter-tabs";
import { IconTile } from "./icon-tile";
import { StatusChip } from "./status-chip";

/** Schnittstelle der gemeinsamen Bausteine (docs/design.md): Fachseiten verlassen sich darauf. */
describe("FilterTabs", () => {
  const html = renderToStaticMarkup(
    createElement(FilterTabs, {
      label: "Status",
      active: "offen",
      items: [
        { id: "offen", label: "Offen", href: "/x", count: 0 },
        { id: "fertig", label: "Erledigt", href: "/x?status=fertig" },
      ],
    }),
  );

  it("benannte Navigation aus Links, genau der aktive trägt aria-current", () => {
    expect(html).toContain('<nav aria-label="Status"');
    const links = html.match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(2);
    expect(links[0]).toContain('aria-current="page"');
    expect(links[1]).not.toContain("aria-current");
    expect(links[1]).toContain('href="/x?status=fertig"');
  });

  it("zeigt eine bekannte Null, aber keine Zahl, wenn sie fehlt", () => {
    expect(html).toContain("(0)");
    expect(html.match(/\(\d*\)/g)).toHaveLength(1);
  });
});

describe("StatusChip und IconTile", () => {
  it("Status hat immer Icon und Text", () => {
    const html = renderToStaticMarkup(StatusChip({ tone: "ok", icon: CircleCheck, children: "Erledigt" }));
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toContain("Erledigt");
  });

  it("IconTile ist für Screenreader unsichtbar", () => {
    const html = renderToStaticMarkup(createElement(IconTile, { tone: "accent", icon: CircleCheck }));
    expect(html).toMatch(/^<span aria-hidden="true"/);
  });
});
