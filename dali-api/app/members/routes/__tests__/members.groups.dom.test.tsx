// @vitest-environment jsdom
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { click, renderDom, typeInto } from "~/test-utils/render";
import Groups from "../members.groups";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({}));
vi.mock("~/lib/groups.server", () => ({}));

it("keeps selection separate from the single named group disclosure and announces filter counts", () => {
  const groups = ["Design", "Engineering"].map((name) => ({
    id: name, name, type: "Static", systemKey: null, memberIds: [], boundTermCodes: [], archived: false,
  }));
  const router = createMemoryRouter([{ path: "/", id: "groups", Component: Groups }], {
    hydrationData: { loaderData: { groups: { groups, members: [], terms: [], viewerId: "me", canManage: true } } },
  });
  const { container } = renderDom(<ToastProvider><DialogProvider><RouterProvider router={router} /></DialogProvider></ToastProvider>);
  const search = container.querySelector<HTMLInputElement>('input[aria-label="Search groups by name"]')!;
  typeInto(search, "design");
  expect(container.querySelector('[role="status"]')?.textContent).toBe("1 group of 2");
  const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]:not([aria-haspopup])")!;
  expect(toggle.textContent).toContain("Design");
  expect(container.querySelector('[aria-label="Delete group Design"]')).not.toBeNull();
  click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(container.querySelector<HTMLInputElement>('[aria-label="Select Design"]')?.checked).toBe(false);
  expect(container.textContent).toContain("No members.");
});
