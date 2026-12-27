// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { Checkbox } from "../Checkbox";

describe("Checkbox partly selected", () => {
  const box = (indeterminate: boolean) => <Checkbox tone="os" aria-label="All" checked={false} onChange={() => {}} indeterminate={indeterminate} />;

  it("draws a dash and reports a mixed state, then goes back", () => {
    const { container, rerender } = renderDom(box(true));
    const input = container.querySelector("input")!;
    expect(input.indeterminate).toBe(true);
    expect(container.querySelector("[data-dash]")).not.toBeNull();
    rerender(box(false));
    expect(input.indeterminate).toBe(false);
    expect(container.querySelector("[data-dash]")).toBeNull();
    expect(container.querySelector(".lucide-check")).not.toBeNull();
  });
});
