// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LOADING_FADE_MS, LOADING_SEGMENTS, LabLoading, usePreload } from "../LabLoading";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let images: { src: string; onload: (() => void) | null; onerror: (() => void) | null }[];

class FakeImage {
  src = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    images.push(this);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  images = [];
  vi.stubGlobal("Image", FakeImage);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const bar = () => host.querySelector('[role="progressbar"]');
const lit = () => host.querySelectorAll(".ag-loading-bar i[data-on]").length;

describe("LabLoading", () => {
  it("fills the bar segment by segment with progress", () => {
    act(() => root.render(createElement(LabLoading, { progress: 0 })));
    expect(lit()).toBe(0);
    expect(host.querySelectorAll(".ag-loading-bar i")).toHaveLength(LOADING_SEGMENTS);
    act(() => root.render(createElement(LabLoading, { progress: 0.55 })));
    expect(lit()).toBe(5);
    expect(bar()?.getAttribute("aria-valuenow")).toBe("5");
  });

  it("fades out once everything has loaded, then leaves the page", () => {
    act(() => root.render(createElement(LabLoading, { progress: 1 })));
    expect(host.querySelector(".ag-loading")?.hasAttribute("data-done")).toBe(true);
    expect(lit()).toBe(LOADING_SEGMENTS);
    act(() => vi.advanceTimersByTime(LOADING_FADE_MS));
    expect(host.querySelector(".ag-loading")).toBeNull();
  });

  it("stays up while anything is still loading", () => {
    act(() => root.render(createElement(LabLoading, { progress: 0.99 })));
    act(() => vi.advanceTimersByTime(5000));
    expect(host.querySelector(".ag-loading")).not.toBeNull();
  });
});

describe("usePreload", () => {
  const SRCS = ["/a.png", "/b.png", "/c.png"];
  let seen: { loaded: number; total: number };
  function Probe({ srcs }: { srcs: readonly string[] }) {
    seen = usePreload(srcs);
    return null;
  }

  it("counts images as they load, and counts a failed image as done so loading can't hang", () => {
    act(() => root.render(createElement(Probe, { srcs: SRCS })));
    expect(images.map((i) => i.src)).toEqual(SRCS);
    expect(seen).toEqual({ loaded: 0, total: 3 });
    act(() => images[0].onload!());
    act(() => images[1].onerror!());
    expect(seen.loaded).toBe(2);
    act(() => images[2].onload!());
    expect(seen).toEqual({ loaded: 3, total: 3 });
  });

  it("stops listening when the page goes away", () => {
    act(() => root.render(createElement(Probe, { srcs: SRCS })));
    act(() => root.render(createElement("div")));
    expect(images.every((i) => i.onload === null && i.onerror === null)).toBe(true);
  });
});
