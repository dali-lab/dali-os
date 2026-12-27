import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OfferingTimeline } from "../OfferingTimeline";

describe("OfferingTimeline empty state", () => {
  it("shows the term columns art with no columns", () => {
    const html = renderToStaticMarkup(
      createElement(OfferingTimeline, { columns: [], rows: [], todayMs: 0, onSelect: () => {}, emptyText: "Terms appear here." }),
    );
    expect(html).toContain('data-empty-state-art="term-columns"');
    expect(html).toContain("No timeline for this year yet");
  });
});
