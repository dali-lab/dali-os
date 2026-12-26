// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Download } from "lucide-react";
import { RouterProvider, createMemoryRouter } from "react-router";

vi.mock("~/components/FeatureFlags", () => ({ useFeatureFlags: () => ({}) }));

import { AdminSectionHeader, ADMIN_SECTIONS } from "~/admin/adminNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function mount(props: Parameters<typeof AdminSectionHeader>[0]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const router = createMemoryRouter([
    {
      id: "routes/layout",
      path: "/",
      loader: () => ({ isAdmin: true }),
      element: createElement(AdminSectionHeader, props),
    },
  ], { hydrationData: { loaderData: { "routes/layout": { isAdmin: true } } } });
  act(() => root.render(createElement(RouterProvider, { router })));
}

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const h1 = () => host.querySelector("h1")!;

describe("AdminSectionHeader", () => {
  it.each(ADMIN_SECTIONS.map((s) => [s.key, s] as const))("shows no title or description on %s", (key, section) => {
    mount({ section: key });
    expect(h1().textContent).toBe(section.label);
    expect(h1().className).toBe("sr-only");
    expect(host.textContent).not.toContain(section.description);
  });

  it("keeps the tabs and the page's actions", () => {
    mount({ section: "platform", controls: [{ key: "export", label: "Export CSV", icon: Download, onClick: vi.fn() }] });
    expect([...host.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Jobs", "Feature flags"]);
    expect(host.textContent).toContain("Export CSV");
  });
});
