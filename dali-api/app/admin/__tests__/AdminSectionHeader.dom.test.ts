// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";

vi.mock("~/components/FeatureFlags", () => ({ useFeatureFlags: () => ({}) }));

import { AdminSectionHeader, ADMIN_SECTIONS } from "~/admin/adminNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function mount(props: { section: string; actions?: ReactNode; title?: ReactNode; description?: ReactNode }) {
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
    mount({ section: "payroll", actions: createElement("button", null, "Export CSV") });
    expect([...host.querySelectorAll("nav a")].map((a) => a.textContent)).toEqual(["Hire setup", "Reconcile"]);
    expect(host.querySelector("button")!.textContent).toBe("Export CSV");
  });

  it("shows a record's own name and details on a detail page", () => {
    mount({ section: "onboarding", title: "Scavenger hunt", description: "Draft" });
    expect(h1().textContent).toBe("Scavenger hunt");
    expect(h1().className).not.toContain("sr-only");
    expect(host.textContent).toContain("Draft");
  });
});
