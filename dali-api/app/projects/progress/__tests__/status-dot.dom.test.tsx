// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusDot } from "../PropertyChip";

describe("StatusDot", () => {
  it("draws Backlog in the dot color that stays visible in dark mode", () => {
    expect(renderToStaticMarkup(<StatusDot status="Backlog" />)).toContain("--os-status-backlog-dot");
  });

  it("is neutral when the status is not known", () => {
    const html = renderToStaticMarkup(<StatusDot status={null} />);
    expect(html).toContain("bg-muted-foreground");
    expect(html).not.toContain("--os-status");
  });

  it("has a smaller size for inline mentions", () => {
    expect(renderToStaticMarkup(<StatusDot status="Todo" size="sm" />)).toContain("h-1.5 w-1.5");
    expect(renderToStaticMarkup(<StatusDot status="Todo" />)).toContain("h-2 w-2");
  });
});
