// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { ProgressBar } from "./ProgressBar";

const bar = (c: HTMLElement) => c.querySelector<HTMLElement>("[role='progressbar']")!;

describe("ProgressBar", () => {
  it("is named, and reports and draws the percentage", () => {
    const { container } = renderDom(<ProgressBar label="Done" pct={40} />);
    expect(bar(container).getAttribute("aria-valuenow")).toBe("40");
    expect(bar(container).getAttribute("aria-label")).toBe("Done");
    expect((bar(container).firstElementChild as HTMLElement).style.width).toBe("40%");
    expect(bar(container).firstElementChild!.className).toContain("bg-os-accent-ink");
  });

  it("clamps out-of-range values", () => {
    const { container } = renderDom(<ProgressBar label="Done" pct={140} />);
    expect(bar(container).getAttribute("aria-valuenow")).toBe("100");
    const low = renderDom(<ProgressBar label="Done" pct={-5} />);
    expect((bar(low.container).firstElementChild as HTMLElement).style.width).toBe("0%");
  });

  it("uses the success fill and passes className through", () => {
    const { container } = renderDom(<ProgressBar label="Done" pct={100} tone="success" className="w-24" />);
    expect(bar(container).firstElementChild!.className).toContain("bg-os-green");
    expect(bar(container).className).toContain("w-24");
  });
});
