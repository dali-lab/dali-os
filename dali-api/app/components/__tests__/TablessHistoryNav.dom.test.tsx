// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/lib/desktop", () => ({ desktopVersion: () => "1.0.0" }));

const { TablessHistoryNav } = await import("~/components/TablessHistoryNav");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount() {
  const Stub = createRoutesStub([
    { path: "*", Component: () => createElement(TablessHistoryNav, { tabs: false }) },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/x"] }));
  });
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("TablessHistoryNav", () => {
  it("puts Refresh ahead of Back and Forward in the desktop shell", async () => {
    await mount();
    const labels = [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(["Refresh", "Back", "Forward"]);
  });

  it("refresh is always clickable, even with no history", async () => {
    await mount();
    const refresh = container.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')!;
    expect(refresh.disabled).toBe(false);
    await act(async () => refresh.click());
    expect(container.querySelector('[aria-label="Refresh"]')).not.toBeNull();
  });
});
