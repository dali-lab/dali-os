// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";
import { ToastProvider } from "~/components/ui/toast";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn(), forbidden: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), canViewForms: vi.fn(), currentTermMemberWhere: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ listAllGroups: vi.fn() }));

import MembersList from "../members";
import AdminConsoleGroups from "../members.groups";

async function mount(path: string, Component: unknown, data: Record<string, unknown>, url: string) {
  const Stub = createRoutesStub([{ path, Component: Component as never, loader: () => data }]);
  const r = renderDom(createElement(ToastProvider, null, createElement(Stub, { initialEntries: [url] })));
  await act(async () => {
    await new Promise((res) => setTimeout(res, 0));
  });
  return r.container;
}

const art = (el: HTMLElement) => el.querySelector("[data-empty-state-art]")?.getAttribute("data-empty-state-art");

describe("members directory empty states", () => {
  const base = { initialFilters: [], canEdit: false };

  it("pictures an alumni directory with no alumni at all", async () => {
    const el = await mount("/members", MembersList, { ...base, rows: [], status: "alumni" }, "/members?status=alumni");
    expect(art(el)).toBe("grad-cap");
    expect(el.textContent).toContain("No alumni yet");
  });

  it("shows the search state when the alumni search matches nobody", async () => {
    const row = { id: "u1", firstName: "Ada", lastName: "Lovelace", email: "ada@example.edu" };
    const el = await mount("/members", MembersList, { ...base, rows: [row], status: "alumni" }, "/members?status=alumni&q=zzz");
    expect(el.querySelector("[data-no-results]")).not.toBeNull();
    expect(el.textContent).toContain("No alumni match");
  });

  it("shows the search state for the active directory", async () => {
    const el = await mount("/members", MembersList, { ...base, rows: [], status: "active" }, "/members");
    expect(el.querySelector("[data-no-results]")).not.toBeNull();
    expect(el.textContent).toContain("No members match");
  });
});

describe("groups empty states", () => {
  it("pictures no groups with a New group action", async () => {
    const el = await mount("/g", AdminConsoleGroups, { groups: [], members: [], terms: [], canManage: true }, "/g");
    expect(art(el)).toBe("huddle");
    expect(el.textContent).toContain("No groups yet");
    const buttons = [...el.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "New group");
    expect(buttons).toHaveLength(1);
  });

  it("offers New group to members who aren't Core", async () => {
    const el = await mount("/g", AdminConsoleGroups, { groups: [], members: [], terms: [], canManage: false, viewerId: "me" }, "/g");
    expect(el.textContent).toContain("No groups yet");
    expect([...el.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "New group")).toHaveLength(1);
  });
});
