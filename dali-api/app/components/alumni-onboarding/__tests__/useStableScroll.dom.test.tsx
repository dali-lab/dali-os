// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useStableScroll } from "../AlumniOnboarding";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness() {
  const ref = useRef<HTMLDivElement>(null);
  useStableScroll(ref);
  return createElement("div", { ref }, createElement("button", { type: "button" }, "Pick"));
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useStableScroll", () => {
  it("holds the window scroll after a click inside it", () => {
    vi.useFakeTimers();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(Harness)));

    host.querySelector("button")!.click();
    Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
    vi.advanceTimersByTime(600);

    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    act(() => root.unmount());
    host.remove();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("cancels its pending scroll restores when it unmounts", () => {
    vi.useFakeTimers();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(Harness)));

    host.querySelector("button")!.click();
    act(() => root.unmount());
    Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
    vi.advanceTimersByTime(600);

    expect(scrollTo).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    host.remove();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });
});
