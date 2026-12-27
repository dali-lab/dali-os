import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TimelineEmpty } from "../TimelineEmptyState";

describe("TimelineEmpty", () => {
  it("draws the timeline bars", () => {
    const html = renderToStaticMarkup(<TimelineEmpty />);
    expect(html).toContain('data-empty-state-art="timeline-bars"');
    expect(html).toContain("No timeline for this board yet");
  });
});
