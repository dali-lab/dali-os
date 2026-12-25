import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PanelFact, PanelFieldValue, PanelRow } from "~/components/PanelField";

describe("PanelRow", () => {
  it("puts the label beside the value", () => {
    expect(renderToStaticMarkup(<PanelRow label="Sprint">Sprint 4</PanelRow>)).toMatch(/Sprint<\/span>.*Sprint 4/);
  });
});

describe("PanelFieldValue", () => {
  it("shows the value, with an arrow that waits for a pointer except on touch", () => {
    const out = renderToStaticMarkup(<PanelFieldValue add="Set sprint">Sprint 4</PanelFieldValue>);
    expect(out).toContain("Sprint 4");
    expect(out).not.toContain("Set sprint");
    expect(out).toMatch(/lucide-chevron-down[^"]*opacity-0 [^"]*touch:opacity-100/);
  });

  it("says what to do while there is no value", () => {
    for (const empty of [null, undefined, "", false]) {
      const out = renderToStaticMarkup(<PanelFieldValue add="Set sprint">{empty}</PanelFieldValue>);
      expect(out).toContain("Set sprint");
      expect(out).toContain("lucide-plus");
    }
  });

  it("keeps the arrow on a status", () => {
    expect(renderToStaticMarkup(<PanelFieldValue add="" arrow="always">To do</PanelFieldValue>)).not.toContain("opacity-0");
  });
});

describe("PanelFact", () => {
  it("is plain text with no arrow, and says None when empty", () => {
    expect(renderToStaticMarkup(<PanelFact>2 of 6 tasks done</PanelFact>)).toContain("2 of 6 tasks done");
    expect(renderToStaticMarkup(<PanelFact />)).toContain("None");
    expect(renderToStaticMarkup(<PanelFact empty="No tasks yet" />)).toContain("No tasks yet");
    expect(renderToStaticMarkup(<PanelFact>x</PanelFact>)).not.toMatch(/button|svg/);
  });
});
