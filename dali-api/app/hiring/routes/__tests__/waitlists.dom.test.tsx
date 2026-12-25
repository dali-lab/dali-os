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
