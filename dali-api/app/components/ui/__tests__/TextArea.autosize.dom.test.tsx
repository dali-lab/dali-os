// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { TextArea } from "../TextArea";

afterEach(() => vi.unstubAllGlobals());

it("fits its text again when it gets narrower, and only then", () => {
  let resized = () => {};
  vi.stubGlobal("CSS", { supports: () => false });
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe() {}
    disconnect() {}
  });
  const { container } = renderDom(<TextArea autosize defaultValue="A long note" />);
  const box = container.querySelector("textarea")!;
  let height = 40;
  Object.defineProperty(box, "scrollHeight", { configurable: true, get: () => height });
  Object.defineProperty(box, "clientWidth", { configurable: true, value: 360 });
  height = 120;
  act(() => resized());
  const fitted = parseFloat(box.style.height);
  expect(fitted).toBeGreaterThanOrEqual(120);
  height = 500;
  act(() => resized());
  expect(parseFloat(box.style.height)).toBe(fitted);
});
