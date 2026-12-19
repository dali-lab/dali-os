// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

const palette = vi.hoisted(() => ({ props: null as null | { portalNav?: { label: string; href: string }[]; searchEndpoint?: string | null } }));

vi.mock("~/components/NotificationBell", () => ({
  useAttentionFeed: () => ({ tasks: [], items: [], projectTasks: [], totals: undefined }),
}));
vi.mock("~/components/AttentionPanel", () => ({ TasksDrawer: () => null, attentionTotal: () => 0 }));
vi.mock("~/components/CommandPalette", () => ({
  CommandPalette: (props: typeof palette.props) => {
    palette.props = props;
    return null;
  },
}));

import { LayoutPortalOS } from "../LayoutPortalOS";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter([
    {
      path: "/",
      Component: () => createElement(LayoutPortalOS, { user: { email: "ada@example.edu", firstName: "Ada" }, children: "page" }),
    },
  ]);
  act(() => root.render(createElement(RouterProvider, { router })));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("LayoutPortalOS", () => {
  it("offers Settings in the palette alongside the portal rows", () => {
    mount();
    const rows = palette.props?.portalNav?.map((r) => [r.label, r.href]);
    expect(rows).toContainEqual(["Settings", "/portal/settings"]);
    expect(rows).toContainEqual(["My applications", "/portal/applications"]);
  });

  it("turns palette search off, since member search returns nothing here", () => {
    mount();
    expect(palette.props?.searchEndpoint).toBeNull();
  });

  it("names the account menu without an em dash", () => {
    mount();
    const button = container.querySelector('[aria-haspopup="menu"]');
    expect(button?.getAttribute("aria-label")).toBe("Account menu for Ada");
  });
});
