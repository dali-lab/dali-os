// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, RouterProvider, createMemoryRouter } from "react-router";
import { CoinBadge } from "../CoinBadge";
import type { EarnReason } from "../earning";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function renderInLayout(layout: unknown, reason: EarnReason) {
  const router = createMemoryRouter(
    [{ id: "routes/layout", path: "/", loader: () => layout, children: [{ index: true, element: createElement(CoinBadge, { reason }) }] }],
    { hydrationData: { loaderData: { "routes/layout": layout } } },
  );
  act(() => root.render(createElement(RouterProvider, { router })));
}

describe("CoinBadge", () => {
  it("shows the coins an action pays, with how and how often, to someone with a pixel avatar", () => {
    renderInLayout({ hasPixelAvatar: true }, "coffee_chat");
    const badge = host.querySelector("[aria-label]")!;
    expect(badge.textContent).toBe("+60");
    expect(badge.getAttribute("aria-label")).toBe(
      "60 coins for your pixel avatar. When someone asks you for a coffee chat, accept it.",
    );
  });

  it("stays hidden for someone without a pixel avatar", () => {
    renderInLayout({ hasPixelAvatar: false }, "story");
    expect(host.textContent).toBe("");
  });

  it("stays hidden outside the app layout, like on pages with no shell", () => {
    act(() => root.render(createElement(MemoryRouter, null, createElement(CoinBadge, { reason: "photo" }))));
    expect(host.textContent).toBe("");
  });
});
