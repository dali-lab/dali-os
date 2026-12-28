// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { RouterProvider, createMemoryRouter, createRoutesStub } from "react-router";
import { renderDom, typeInto } from "~/test-utils/render";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn(), forbidden: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isCurrentMember: vi.fn(), canViewForms: vi.fn(), currentTermMemberWhere: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ listAllGroups: vi.fn() }));

import MembersList from "../members";
import AdminConsoleGroups from "../members.groups";

async function mount(path: string, Component: unknown, data: Record<string, unknown>, url: string) {
  const Stub = createRoutesStub([{ path, Component: Component as never, loader: () => data }]);
  const r = renderDom(createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: [url] }))));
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

  const group = (id: string, name: string, archived: boolean) => ({
    id, name, archived, type: "Static", systemKey: null, memberIds: ["m1"], staticMemberIds: ["m1"], boundTermCodes: [], createdById: null, slackChannelId: null,
  });
  const some = {
    groups: [group("a", "Kayak club", false), group("b", "Old crew", true)],
    members: [], terms: [], canManage: false, viewerId: "me",
  };

  it("reads the status and the search from the address", async () => {
    const active = await mount("/g", AdminConsoleGroups, some, "/g");
    expect(active.textContent).toContain("Kayak club");
    expect(active.textContent).not.toContain("Old crew");
    const archived = await mount("/g", AdminConsoleGroups, some, "/g?status=archived");
    expect(archived.textContent).toContain("Old crew");
    expect(archived.textContent).not.toContain("Kayak club");
    const none = await mount("/g", AdminConsoleGroups, some, "/g?q=zzz");
    expect(none.querySelector("[data-no-results]")).not.toBeNull();
  });

  it("puts the Active and Archived switch first, and says when nothing is archived", async () => {
    const el = await mount("/g", AdminConsoleGroups, { ...some, groups: [some.groups[0]] }, "/g");
    const archived = [...el.querySelectorAll<HTMLElement>('[aria-label="Group status"] [role="radio"]')].find((r) => r.textContent === "Archived")!;
    await act(async () => archived.click());
    expect(el.textContent).toContain("No archived groups");
  });
});

describe("People tabs", () => {
  const people = { rows: [], status: "active", initialFilters: [], groups: [], domains: [] };
  const tabs = (el: HTMLElement) =>
    [...el.querySelectorAll('[data-slot="tabs"] a')].map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")]);
  const buttons = (el: HTMLElement) => [...el.querySelectorAll('[data-slot="controls"] button')].map((b) => b.textContent);

  it("links the directory and the groups, with New member in the row for Core", async () => {
    const el = await mount("/members", MembersList, { ...people, canEdit: true, canOpenGroups: true }, "/members");
    expect(tabs(el)).toEqual([["Directory", "/members", "page"], ["Groups", "/members/groups", null]]);
    expect(buttons(el)).toEqual(["New member"]);
  });

  it("opens on Groups with New group in the row", async () => {
    const group = { id: "a", name: "Kayak club", archived: false, type: "Static", systemKey: null, memberIds: ["m1"], boundTermCodes: [], createdById: null };
    const el = await mount("/members/groups", AdminConsoleGroups, { groups: [group], members: [], terms: [], canManage: false, viewerId: "me" }, "/members/groups");
    expect(tabs(el)).toEqual([["Directory", "/members", null], ["Groups", "/members/groups", "page"]]);
    expect(buttons(el)).toEqual(["New group"]);
  });

  it("draws no row for someone who can't open groups", async () => {
    const el = await mount("/members", MembersList, { ...people, canEdit: false, canOpenGroups: false }, "/members");
    expect(el.querySelector('[data-slot="tabs"]')).toBeNull();
    expect(el.textContent).not.toContain("Groups");
  });
});

it("keeps the Alumni tab when a search is typed while it loads", async () => {
  const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
  const loader = async ({ request }: { request: Request }) => {
    const alumni = new URL(request.url).searchParams.get("status") === "alumni";
    if (alumni) await new Promise((r) => setTimeout(r, 800));
    return { rows: [], status: alumni ? "alumni" : "active", initialFilters: [], canEdit: false };
  };
  const router = createMemoryRouter([{ path: "/members", Component: MembersList as never, loader }], { initialEntries: ["/members"] });
  const { container } = renderDom(createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(RouterProvider, { router }))));
  await wait(20);
  act(() => [...container.querySelectorAll<HTMLElement>("[role=radio]")].find((r) => r.textContent === "Alumni")!.click());
  typeInto(container.querySelector<HTMLInputElement>("input[type=search], input[type=text], input:not([type])")!, "ann");
  await wait(1400);
  expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ status: "alumni", q: "ann" });
});

it("says why a change to a group was refused", async () => {
  const group = { id: "a", name: "Kayak club", archived: false, type: "Static", systemKey: null, memberIds: ["m1"], staticMemberIds: ["m1"], boundTermCodes: [], createdById: "me", slackChannelId: null };
  const Stub = createRoutesStub([
    { path: "/g", Component: AdminConsoleGroups as never, loader: () => ({ groups: [group], members: [], terms: [], canManage: true, viewerId: "me" }), action: () => ({ error: "Group not found" }) },
  ]);
  const { container } = renderDom(createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/g"] }))));
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  await settle();
  act(() => container.querySelector<HTMLElement>('[aria-label="Archive group"]')!.click());
  await settle();
  expect(document.querySelector("[data-toasts]")!.textContent).toContain("Group not found");
});
