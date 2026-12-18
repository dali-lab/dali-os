import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FilterPill,
  customizeButtonClass,
  filterPanelClass,
  filterPillStateClass,
} from "~/components/ui/filter-panel";

function pill(props: { selected: boolean; size?: "sm" | "md"; variant?: "default" | "filled" }) {
  return renderToStaticMarkup(
    createElement(FilterPill, { onClick: () => {}, ...props, children: "Label" }),
  );
}

describe("FilterPill", () => {
  it("draws the default selected pill as an accent tint", () => {
    const html = pill({ selected: true });
    expect(html).toContain("bg-os-accent/15 text-os-accent");
    expect(html).toContain('aria-pressed="true"');
  });

  it("draws the default unselected pill on the button wash with no outline, even at md", () => {
    const html = pill({ selected: false, size: "md" });
    expect(html).toContain("bg-os-btn text-os-grey");
    expect(html).not.toMatch(/\bborder\b/);
  });

  it("fills the selected pill solid in the filled variant", () => {
    expect(pill({ selected: true, variant: "filled", size: "md" })).toContain(
      "bg-os-accent font-medium text-os-on-accent",
    );
  });

  it("rests the filled variant on the button wash, with no outline at any size", () => {
    for (const size of ["sm", "md"] as const) {
      const cls = filterPillStateClass(false, size, "filled");
      expect(cls).toContain("bg-os-btn");
      expect(cls).not.toMatch(/\bborder/);
    }
  });
});

describe("filter panel classes", () => {
  it("marks the customize button active with the accent wash, never an outline", () => {
    expect(customizeButtonClass(true)).toContain("bg-os-accent/15 text-os-accent");
    expect(customizeButtonClass(false)).not.toContain("text-os-accent");
    expect(customizeButtonClass(true)).not.toMatch(/\bborder/);
  });

  it("layers the panel above floating content", () => {
    expect(filterPanelClass()).toContain("z-[60]");
  });
});
