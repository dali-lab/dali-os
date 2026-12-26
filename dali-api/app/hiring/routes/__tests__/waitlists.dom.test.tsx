// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({}) }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/hiring/lib/waitlist.server", () => ({ listActiveWaitlistEntries: vi.fn() }));
vi.mock("~/hiring/lib/hiring-emails.server", () => ({ getHiringEmail: vi.fn() }));

import WaitlistsPage from "~/hiring/routes/waitlists";

const entry = {
  domainApplicationId: "da1",
  waitlistRank: 1,
  waitlistedAt: "2026-10-01T12:00:00.000Z",
  applicant: { id: "u1", firstName: "Ada", lastName: "Lovelace" },
  domain: { id: "d1", name: "Design", displayName: "Design" },
  cycle: { id: "c1", name: "Fall hiring", applicants: "Students" },
};

async function open(entries: object[], at = "/") {
  const Stub = createRoutesStub([
    { path: "/", Component: WaitlistsPage, loader: () => ({ entries, continuedInterestEmail: null }) },
  ]);
  const { container } = renderDom(createElement(Stub, { initialEntries: [at] }));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return container;
}
const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
const grace = { ...entry, domainApplicationId: "da2", rank: 1, applicant: { id: "u2", firstName: "Grace", lastName: "Hopper" }, cycle: { id: "c2", name: "Winter 2027", applicants: "Students" } };

describe("waitlists page", () => {
  it("has an empty state and no toolbar when no one is waitlisted", async () => {
    const container = await open([]);
    expect(container.querySelector(".os-empty-art")).not.toBeNull();
    expect(container.textContent).toContain("No one is on a waitlist");
    expect(container.querySelector('[data-slot="filter-bar"]')).toBeNull();
  });

  it("picks the cycle at the front of the toolbar, and shows only its people", async () => {
    const container = await open([{ ...entry, rank: 1 }, grace], "/?cycle=c2");
    expect(container.querySelector('[data-slot="filter-bar"] [aria-label="Hiring cycle"]')?.textContent).toContain("27W");
    expect(container.textContent).toContain("Grace Hopper");
    expect(container.textContent).not.toContain("Ada Lovelace");
  });

  it("says people are tied in a notice", async () => {
    const container = await open([{ ...entry, rank: 1 }, grace]);
    const notice = container.querySelector('[data-notice="warning"]')!;
    expect(notice.textContent).toContain("2 people share a spot.");
    expect(button(notice, "Keep this order")).toBeDefined();
  });

  it("keeps row buttons grey and makes Remove all red", async () => {
    const container = await open([{ ...entry, rank: 1 }]);
    expect(container.querySelector(".dali-btn--primary")).toBeNull();
    expect(button(container, "Remove from waitlist")!.className).toContain("dali-btn--secondary");
    await act(async () => button(container, "Remove all from waitlist")!.click());
    expect(button(document.body, "Remove all")!.className).toContain("dali-btn--destructive");
  });
});

describe("waitlist row", () => {
  it("puts the buttons under the name on a phone, so the name keeps its width", async () => {
    const Stub = createRoutesStub([
      { path: "/", Component: WaitlistsPage, loader: () => ({ entries: [entry], continuedInterestEmail: null }) },
    ]);
    const { container } = renderDom(createElement(Stub, { initialEntries: ["/"] }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const row = container.querySelector('a[href="/hiring/applications/da1"]')!.closest("li")!;
    const accept = [...row.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Accept")!;
    const actions = [...row.children].find((c) => c.contains(accept))!;
    expect(row.className.split(" ")).toEqual(expect.arrayContaining(["flex-wrap", "sm:flex-nowrap"]));
    expect(actions.className.split(" ")).toEqual(expect.arrayContaining(["w-full", "sm:w-auto"]));
  });
});
