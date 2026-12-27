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

const entry = {
  id: "e1",
  createdAt: "2026-01-01T00:00:00Z",
  action: "project.update",
  actor: null,
  actorId: null,
  target: null,
  resolvedTarget: { label: "Atlas", href: null },
  targetId: "p1",
  metadata: null,
  ip: null,
};

async function mount(url: string, entries: unknown[] = [], hasNext = false) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        Component: AdminConsoleActivity,
        loader: ({ request }) => {
          const p = new URL(request.url).searchParams;
          const filters = {
            person: p.get("q") ?? undefined,
            area: p.get("area") ?? undefined,
            targetId: p.get("targetId") ?? undefined,
            userId: p.get("userId") ?? undefined,
          };
          return { page: 1, hasNext, filters, anyFilter: p.size > 0, actions: [], areas: [{ value: "auth", label: "Sign-in" }], entries, now: "2026-01-01T00:00:00Z" };
        },
      },
    ],
    { initialEntries: [url] },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
    await new Promise((r) => setTimeout(r, 30));
  });
  return router;
}

const press = (button: Element | null | undefined) =>
  act(async () => {
    (button as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 400));
  });

it("clears the person search along with the filters when nothing matches", async () => {
  const router = await mount("/?q=zzzz&area=auth");
  await press(host.querySelector("[data-no-results] button"));
  expect(router.state.location.search).toBe("");
  expect(host.querySelector("[data-no-results]")).toBeNull();
});

it("names the record a link opened it on, and Clear takes that off", async () => {
  const router = await mount("/?targetId=p1", [entry]);
  expect(host.textContent).toContain("RecordAtlas");
  await press([...host.querySelectorAll("button")].find((b) => b.textContent === "Clear"));
  expect(router.state.location.search).toBe("");
  expect(host.textContent).not.toContain("RecordAtlas");
});

it("clears a record and a person link from the empty state", async () => {
  const router = await mount("/?targetId=p1&userId=u1");
  await press(host.querySelector("[data-no-results] button"));
  expect(router.state.location.search).toBe("");
});

it("keeps the search in the box's own parameter on the next page", async () => {
  await mount("/?q=kiran", [entry], true);
  const next = [...host.querySelectorAll("a")].find((a) => a.getAttribute("href")?.includes("page=2"))!;
  expect(new URL(next.href, "http://x").searchParams.get("q")).toBe("kiran");
});
