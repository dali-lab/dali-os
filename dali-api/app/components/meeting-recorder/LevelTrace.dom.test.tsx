// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LevelTrace, pushLevel, TRACE_LENGTH } from "./LevelTrace";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("pushLevel", () => {
  it("appends the newest reading and drops the oldest at the fixed length", () => {
    const start = Array.from({ length: 4 }, (_, i) => i / 10);
    expect(pushLevel(start, 0.9, 4)).toEqual([0.1, 0.2, 0.3, 0.9]);
  });

  it("clamps readings to 0..1 and treats non-numbers as silence", () => {
    expect(pushLevel([], 3, 4)).toEqual([1]);
    expect(pushLevel([], -1, 4)).toEqual([0]);
    expect(pushLevel([], Number.NaN, 4)).toEqual([0]);
  });
});

describe("LevelTrace", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const levels = () =>
    [...container.querySelectorAll<HTMLElement>("[data-level]")].map((b) => Number(b.dataset.level));
  const tick = (n: number) => act(() => void vi.advanceTimersByTime(120 * n));

  it("starts as a flat line of the full length", () => {
    act(() => root.render(createElement(LevelTrace, { level: 0 })));
    expect(levels()).toHaveLength(TRACE_LENGTH);
    expect(levels().every((v) => v === 0)).toBe(true);
  });

  it("records what the input actually did, newest on the right", () => {
    act(() => root.render(createElement(LevelTrace, { level: 0 })));
    act(() => root.render(createElement(LevelTrace, { level: 0.8 })));
    tick(2);
    act(() => root.render(createElement(LevelTrace, { level: 0.1 })));
    tick(1);
    const seen = levels();
    expect(seen.slice(-3)).toEqual([0.8, 0.8, 0.1]);
    expect(seen.slice(0, -3).every((v) => v === 0)).toBe(true);
  });

  it("keeps the same length however long it runs", () => {
    act(() => root.render(createElement(LevelTrace, { level: 0.5 })));
    tick(200);
    expect(levels()).toHaveLength(TRACE_LENGTH);
  });

  it("draws a taller bar for a louder reading and never a zero-height one", () => {
    act(() => root.render(createElement(LevelTrace, { level: 0 })));
    act(() => root.render(createElement(LevelTrace, { level: 1 })));
    tick(1);
    const bars = [...container.querySelectorAll<HTMLElement>("[data-level]")];
    const newest = bars[bars.length - 1];
    const oldest = bars[0];
    expect(newest.style.height).toBe("100%");
    expect(oldest.style.height).toBe("8%");
  });
});
