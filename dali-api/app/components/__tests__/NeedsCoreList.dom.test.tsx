// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { NeedsCoreList } from "../NeedsCoreList";

let root: Root;
let container: HTMLDivElement;

async function mount(props: Parameters<typeof NeedsCoreList>[0]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter([{ path: "/", element: createElement(NeedsCoreList, props) }]);
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
  });
  return container;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("NeedsCoreList", () => {
  it("shows each item with its action and the total", async () => {
    const el = await mount({
      count: 2,
      emptyNote: "",
      items: [{ key: "a", text: "Member agreement isn't set up for 27W", href: "/core/agreements/d1", action: "Set up", icon: "other" }],
    });
    expect(el.textContent).toContain("Needs Core");
    expect(el.textContent).toContain("Member agreement isn't set up for 27W");
    const link = el.querySelector("a")!;
    expect(link.textContent).toBe("Set up");
    expect(link.getAttribute("href")).toBe("/core/agreements/d1");
  });

  it("says nothing needs Core, with a status line, when empty", async () => {
    const el = await mount({ count: 0, items: [], emptyNote: "Every winter response is in." });
    expect(el.textContent).toContain("Nothing needs Core.");
    expect(el.textContent).toContain("Every winter response is in.");
    expect(el.querySelector("a")).toBeNull();
  });
});
