// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDom } from "~/test-utils/render";
import { Splitter } from "../Splitter";

describe("Splitter on touch", () => {
  it.each(["horizontal", "vertical"] as const)("keeps a %s drag from turning into a page scroll", (direction) => {
    const { container } = renderDom(<Splitter direction={direction} first={<p>a</p>} second={<p>b</p>} />);
    const separator = container.querySelector('[role="separator"]')!;
    expect(separator.className.split(" ")).toContain("touch-none");
  });

  it("widens the hit area only on touch screens", () => {
    const { container } = renderDom(<Splitter direction="vertical" first={<p>a</p>} second={<p>b</p>} />);
    const hit = container.querySelector('[role="separator"] > span')!;
    expect(hit.className.split(" ")).toEqual(expect.arrayContaining(["-inset-y-1.5", "touch:-inset-y-3"]));
  });
});
