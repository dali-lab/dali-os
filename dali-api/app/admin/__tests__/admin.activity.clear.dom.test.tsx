// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn(), isCore: vi.fn() }));
vi.mock("~/admin/lib/people.server", () => ({ loadPeopleById: vi.fn() }));
vi.mock("~/admin/adminNav", () => ({ AdminSectionHeader: () => null, adminHandle: () => ({}) }));

import AdminConsoleActivity from "../routes/admin.activity";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("clears the person search along with the filters when nothing matches", async () => {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        Component: AdminConsoleActivity,
        loader: ({ request }) => {
          const p = new URL(request.url).searchParams;
          const filters = { person: p.get("person") ?? undefined, area: p.get("area") ?? undefined };
          return { page: 1, hasNext: false, filters, anyFilter: p.size > 0, actions: [], areas: [{ value: "auth", label: "Sign-in" }], entries: [], now: "2026-01-01T00:00:00Z" };
        },
      },
    ],
    { initialEntries: ["/?person=zzzz&area=auth"] },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await new Promise((r) => setTimeout(r, 30));
  });
  await act(async () => {
    host.querySelector<HTMLButtonElement>("[data-no-results] button")!.click();
    await new Promise((r) => setTimeout(r, 400));
  });
  expect(router.state.location.search).toBe("");
  expect(host.querySelector("[data-no-results]")).toBeNull();
});
