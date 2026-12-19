// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { renderDom } from "~/test-utils/render";
import { CycleChooser, type CycleChoice } from "~/components/portal/apply/CycleChooser";

function render(cycles: CycleChoice[], requested: { name: string | null } | null) {
  const router = createMemoryRouter([{ path: "/", element: createElement(CycleChooser, { cycles, requested }) }]);
  return renderDom(createElement(RouterProvider, { router }));
}
const text = () => document.body.textContent ?? "";
const winter: CycleChoice = { id: "c1", name: "Winter", closesOn: "Jan 9", href: "/portal/apply/c1" };

describe("CycleChooser", () => {
  it("lists the open cycles with their close dates", () => {
    render([winter], null);
    expect(text()).toContain("Pick a cycle");
    expect(text()).toContain("WinterCloses Jan 9");
  });

  it("says a requested round is closed and points at what is open", () => {
    render([winter], { name: "Fall" });
    expect(text()).toContain("That application round is closed");
    expect(text()).toContain("Fall isn't taking applications anymore. These are open now.");
    expect(document.querySelector('a[href="/portal/apply/c1"]')).toBeTruthy();
  });

  it("shows an empty state with a way back when nothing is open", () => {
    render([], { name: null });
    expect(text()).toContain("That link isn't taking applications.");
    expect(text()).toContain("No applications are open right now");
    expect(document.querySelector('a[href="/portal"]')).toBeTruthy();
  });
});
