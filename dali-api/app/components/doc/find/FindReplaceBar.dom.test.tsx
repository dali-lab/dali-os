// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FindReplaceBar } from "./FindReplaceBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

it("focuses the search field without scrolling the page", () => {
  const focus = vi.spyOn(HTMLInputElement.prototype, "focus");
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() => root.render(createElement(FindReplaceBar, { editor: { onChange: () => () => {} } as never, canEdit: true, onClose: vi.fn() })));
  expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
});
