// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { adminTrail } from "~/admin/adminNav";
import { PageBarTrail, trailEntries } from "~/components/Breadcrumbs";
import { pageBarCrumbs } from "~/components/shell/page-bar-model";
import { coreTrail } from "~/core/coreNav";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

describe("Admin and Core trails", () => {
  it.each([
    ["/admin/platform/jobs", adminTrail("jobs"), [["Admin", "/admin"], ["Platform", "/admin/platform"], ["Jobs", null]]],
    ["/admin/payroll/reconcile", adminTrail("reconcile"), [["Admin", "/admin"], ["Payroll", "/admin/payroll/hire-setup"], ["Reconcile", null]]],
    ["/core/communications/email", coreTrail("email"), [["Core", "/core"], ["Communications", "/core/communications"], ["Email templates", null]]],
  ])("draw %s as links with no menus, like every other page", (path, trail, expected) => {
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    act(() => root!.render(<MemoryRouter><PageBarTrail crumbs={pageBarCrumbs({ path, trail, title: "" })} /></MemoryRouter>));
    const drawn = [...container.querySelectorAll("[data-crumb]")].map((c) => [
      c.lastElementChild!.textContent,
      c.querySelector("a")?.getAttribute("href") ?? null,
    ]);
    expect(drawn).toEqual(expected);
    expect(container.querySelector("button")).toBeNull();
  });
});

describe("a long trail", () => {
  it("folds every parent into one entry on a phone, and only the middle elsewhere", () => {
    const trail = ["Partners", "Organizations", "Acme", "Contacts", "Ada"].map((label) => ({ label }));
    const shape = (narrow: boolean) => trailEntries(trail, narrow).map((e) => (Array.isArray(e) ? e.map((c) => c.label) : e.label));
    expect(shape(true)).toEqual([["Partners", "Organizations", "Acme", "Contacts"], "Ada"]);
    expect(shape(false).filter(Array.isArray)).toHaveLength(1);
    expect(shape(false)[0]).toBe("Partners");
    expect(trailEntries(trail.slice(0, 2), true)).toEqual(trail.slice(0, 2));
  });
});
