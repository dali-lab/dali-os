// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { click, renderDom } from "~/test-utils/render";
import { PresentStage } from "../PresentStage";

class FakeResizeObserver {
  constructor(private cb: (entries: unknown[]) => void) {}
  observe() {
    this.cb([]);
  }
  disconnect() {}
}

beforeEach(() => vi.stubGlobal("ResizeObserver", FakeResizeObserver));
afterEach(() => vi.unstubAllGlobals());

const base = {
  slideIds: ["a", "b", "c"],
  renderSlide: (id: string) => createElement("i", { "data-at": id }),
};
const btn = (c: HTMLElement, label: string) => c.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

describe("PresentStage touch controls", () => {
  it("are off unless asked for, so followers and desktop keep a clean stage", () => {
    const { container } = renderDom(createElement(PresentStage, { ...base, index: 1, onIndexChange: vi.fn(), onExit: vi.fn() }));
    expect(container.querySelector("[data-testid=present-touch-controls]")).toBeNull();
  });

  it("show only on touch and drive previous, next and end", () => {
    const onIndexChange = vi.fn();
    const onExit = vi.fn();
    const { container } = renderDom(createElement(PresentStage, { ...base, index: 1, onIndexChange, onExit, touchControls: true }));
    const cluster = container.querySelector("[data-testid=present-touch-controls]")!;
    expect(cluster.className).toMatch(/(^| )hidden( |$)/);
    expect(cluster.className).toContain("touch:flex");
    click(btn(container, "Previous slide")!);
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
    click(btn(container, "Next slide")!);
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    click(btn(container, "End presentation")!);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("moves through build steps when the host tracks positions", () => {
    const onPositionChange = vi.fn();
    const { container } = renderDom(
      createElement(PresentStage, { ...base, index: 1, step: 1, stepsOf: (i: number) => [0, 2, 0][i], onIndexChange: vi.fn(), onPositionChange, touchControls: true }),
    );
    click(btn(container, "Previous slide")!);
    expect(onPositionChange).toHaveBeenLastCalledWith({ index: 1, step: 0 });
  });

  it("leaves out previous and next when the stage cannot navigate", () => {
    const { container } = renderDom(createElement(PresentStage, { ...base, index: 0, onIndexChange: vi.fn(), onExit: vi.fn(), navigable: false, touchControls: true }));
    expect(btn(container, "Previous slide")).toBeNull();
    expect(btn(container, "End presentation")).not.toBeNull();
  });
});
