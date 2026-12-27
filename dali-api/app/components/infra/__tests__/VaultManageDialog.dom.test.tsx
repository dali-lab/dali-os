// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { VaultManageDialog } from "../VaultManageDialog";
import type { VaultManageData, VaultManageMember } from "~/lib/infra/infra-page-types";
import { button, click, mountInRouter, text, unmount } from "./page-fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();
const posted = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));

const member = (over: Partial<VaultManageMember>): VaultManageMember => ({
  id: "m1",
  name: "Ada Lovelace",
  email: "ada@example.edu",
  role: "PM",
  status: 2,
  twoFactorEnabled: true,
  staffed: true,
  lastTerm: null,
  manager: false,
  ...over,
});

const data: VaultManageData = {
  groupName: "Trails",
  members: [
    member({}),
    member({ id: "m2", name: "Lynn Conway", email: "lynn@example.edu", role: "Developer", status: 1, twoFactorEnabled: false }),
    member({ id: "m3", name: "Alan Kay", email: "alan@example.edu", staffed: false, lastTerm: "26S", role: null }),
    member({ id: "m4", name: "Barbara Liskov", email: "barbara@example.edu", status: -1, staffed: false, lastTerm: "26X", role: null }),
    member({ id: "m5", name: "Grace Hopper", email: "grace@example.edu", status: 0 }),
    member({ id: "m6", name: "Org Owner", email: "owner@example.edu", manager: true }),
  ],
  missing: [{ name: "Radia Perlman", email: "radia@example.edu" }],
  collections: [
    { id: "3f2a1b9cdeadbeef", label: "Collection 3f2a1b9c", items: 9, opens: 31 },
    { id: "c2", label: "Trails shared", items: 1, opens: null },
  ],
  allCollections: [{ id: "3f2a1b9cdeadbeef", label: "Collection 3f2a1b9c" }, { id: "c2", label: "Trails shared" }, { id: "c3", label: "Other" }],
  orgUrl: "https://vault.example.edu/#/organizations/org",
};

const mount = () =>
  mountInRouter(createElement(VaultManageDialog, { open: true, onClose: vi.fn(), projectId: "p1", projectName: "Trail conditions map", data }));
const row = (name: string) => [...document.body.querySelectorAll<HTMLElement>("div.grid")].find((r) => r.textContent?.includes(name))!;
const rowButton = (name: string, label: string) => [...row(name).querySelectorAll("button")].find((b) => b.textContent === label);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, added: 1 })));
});
afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("VaultManageDialog", () => {
  it("lists members with one status word, 2FA, role and the not staffed label", async () => {
    await mount();
    const t = text();
    expect(t).toContain("Trail conditions map");
    expect(t).toContain("Vaultwarden group · 6 members");
    expect(row("Ada Lovelace").textContent).toContain("ada@example.edu · PM");
    expect(row("Ada Lovelace").textContent).toContain("Confirmed");
    expect(row("Lynn Conway").textContent).toContain("Not confirmed");
    expect(row("Lynn Conway").textContent).toContain("Off");
    expect(row("Grace Hopper").textContent).toContain("Invited");
    expect(row("Barbara Liskov").textContent).toContain("Revoked");
    expect(row("Alan Kay").textContent).toContain("Not staffed this term · last staffed in 26S");
    expect(t).toContain("Staffed, not in the group yet");
  });

  it("offers Restore for a revoked person, Re-invite for an invited one, and nothing for org managers", async () => {
    await mount();
    expect(rowButton("Barbara Liskov", "Restore")).toBeTruthy();
    expect(rowButton("Barbara Liskov", "Revoke")).toBeUndefined();
    expect(rowButton("Grace Hopper", "Re-invite")).toBeTruthy();
    expect(rowButton("Ada Lovelace", "Re-invite")).toBeUndefined();
    expect(row("Org Owner").textContent).toContain("Managed in Vaultwarden");
    expect(rowButton("Org Owner", "Revoke")).toBeUndefined();
    expect(rowButton("Org Owner", "Remove")).toBeUndefined();
  });

  it("asks before revoking, naming the person and saying it covers every group", async () => {
    await mount();
    await click(rowButton("Lynn Conway", "Revoke"));
    expect(text()).toContain("Revoke Lynn Conway?");
    expect(text()).toContain("Revoking covers every group in the Vaultwarden org until they are restored.");
    expect(fetchMock).not.toHaveBeenCalled();
    await click([...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Revoke").pop());
    expect(posted()).toEqual([{ intent: "vault.member", projectId: "p1", memberId: "m2", action: "revoke" }]);
    expect(text()).toContain("Revoked Lynn Conway");
  });

  it("revokes nothing when the confirm is cancelled", async () => {
    await mount();
    await click(rowButton("Lynn Conway", "Revoke"));
    await click(button("Cancel"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks before removing and only removes that person", async () => {
    await mount();
    await click(rowButton("Alan Kay", "Remove"));
    expect(text()).toContain("Remove Alan Kay?");
    expect(fetchMock).not.toHaveBeenCalled();
    await click([...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Remove").pop());
    expect(posted()).toEqual([{ intent: "vault.remove", projectId: "p1", emails: ["alan@example.edu"] }]);
    expect(text()).toContain("Removed Alan Kay from the group");
  });

  it("restores and re-invites without a confirm", async () => {
    await mount();
    await click(rowButton("Barbara Liskov", "Restore"));
    await click(rowButton("Grace Hopper", "Re-invite"));
    expect(posted()).toEqual([
      { intent: "vault.member", projectId: "p1", memberId: "m4", action: "restore" },
      { intent: "vault.member", projectId: "p1", memberId: "m5", action: "reinvite" },
    ]);
  });

  it("adds staffed people who are missing", async () => {
    await mount();
    await click(button("Add to group"));
    expect(posted()).toEqual([{ intent: "vault.sync", projectId: "p1" }]);
    expect(text()).toContain("Added 1 person to the group");
  });

  it("shows each collection by label with items, opens and a web vault link", async () => {
    await mount();
    expect(text()).toContain("Collection 3f2a1b9c");
    expect(text()).toContain("9 items · 31 opens in 30 days");
    expect(text()).toContain("1 item");
    const links = [...document.body.querySelectorAll<HTMLAnchorElement>("a")].map((a) => a.getAttribute("href"));
    expect(links).toContain("https://vault.example.edu/#/organizations/org/vault?collectionId=3f2a1b9cdeadbeef");
    expect(links).toContain("https://vault.example.edu/#/organizations/org/groups");
  });

  it("saves the group's collections from Edit", async () => {
    await mount();
    await click(button("Edit"));
    await click(button("Save"));
    expect(posted()).toEqual([{ intent: "vault.collections", projectId: "p1", collectionIds: ["3f2a1b9cdeadbeef", "c2"] }]);
    expect(text()).toContain("Updated the group's collections");
  });

  it("shows the plain error from a failed action and keeps the dialog", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "That person isn't in this project's group." }), { status: 400 }));
    await mount();
    await click(rowButton("Barbara Liskov", "Restore"));
    expect(text()).toContain("That person isn't in this project's group.");
    expect(text()).toContain("Vaultwarden group");
  });

  it("says when the group has no one in it", async () => {
    await mountInRouter(createElement(VaultManageDialog, { open: true, onClose: vi.fn(), projectId: "p1", projectName: "Trails", data: { ...data, members: [] } }));
    expect(text()).toContain("No one is in this group yet.");
  });
});
