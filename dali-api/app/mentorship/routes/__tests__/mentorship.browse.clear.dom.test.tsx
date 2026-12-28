// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("../../lib/term-forms.server", () => ({ loadTermForms: vi.fn(), setTermForm: vi.fn() }));
vi.mock("~/projects/lib/form-slots", () => ({ listSelectableForms: vi.fn() }));
vi.mock("../../components/MentorGrid", () => ({ MentorGridTable: () => <div data-grid /> }));

import { ToastProvider } from "~/components/ui/toast";
import MentorshipBrowse from "../mentorship.browse";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATA = {
  filters: { query: "", termId: "t1" },
  options: { domains: [{ id: "d1", label: "Design" }], terms: [{ id: "t1", code: "26F", isCurrent: true }] },
  grid: {
    weeks: [1],
    currentWeek: 1,
    termSelected: true,
    mentors: [
      {
        mentor: { id: "m1", firstName: "Ada", lastName: "Lovelace" },
        rows: [{ key: "r1", mentee: { id: "m2", firstName: "Grace", lastName: "Hopper" }, domainId: "d1", domainCode: "DES", projectName: "Maps", cells: [] }],
      },
    ],
  },
  nudgeRecipients: [],
  termForms: null,
  formOptions: [],
  isCore: false,
  viewerId: "m1",
  collabToken: null,
  userName: "Ada",
};

let root: Root;
let host: HTMLDivElement;
beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it.each([
  ["the column filters alone", "?f.domain=Engineering", []],
  ["the search and the column filters", "?q=zzz&f.domain=Engineering", []],
  ["filters the page opened with", "", [{ columnKey: "domain", values: ["Engineering"] }]],
])("clears %s when no pair matches", async (_name, search, initialFilters) => {
  const router = createMemoryRouter(
    [{ path: "/", Component: MentorshipBrowse, loader: () => ({ ...DATA, initialFilters }) }],
    { initialEntries: [`/${search}`] },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(<ToastProvider><RouterProvider router={router} /></ToastProvider>);
    await new Promise((r) => setTimeout(r, 30));
  });
  const empty = host.querySelector("[data-no-results]")!;
  expect(empty.textContent).toContain("No pairs match");
  expect(empty.textContent).not.toContain('""');
  await act(async () => {
    empty.querySelector("button")!.click();
    await new Promise((r) => setTimeout(r, 400));
  });
  expect(host.querySelector("[data-no-results]")).toBeNull();
  expect(host.querySelector("[data-grid]")).not.toBeNull();
});

it.each([true, false])("offers Core Assign form only when it's enabled (%s)", async (assignFormEnabled) => {
  const router = createMemoryRouter(
    [{ path: "/", Component: MentorshipBrowse, loader: () => ({ ...DATA, initialFilters: [], isCore: true, assignFormEnabled }) }],
    { initialEntries: ["/"] },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => {
    root.render(<ToastProvider><RouterProvider router={router} /></ToastProvider>);
    await new Promise((r) => setTimeout(r, 30));
  });
  const labels = [...host.querySelectorAll("button")].map((b) => b.textContent?.trim());
  expect(labels).toContain("Templates");
  expect(labels.includes("Assign form")).toBe(assignFormEnabled);
});
