// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));

import { ShareDialog } from "~/components/sharing/ShareDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | undefined;
let root: Root | undefined;

const SOURCES = {
  rows: [
    { key: "project:bs", label: "Bike Share project team", count: 7, permission: "Edit", origin: "space", originText: "From the Bike Share space" },
    { key: "lab", label: "Everyone in the lab", permission: "View", origin: "space", originText: "From the Bike Share space" },
    { key: "user:mary", label: "Mary Reed", permission: "Comment", origin: "folder", originText: "From folder Research", folderId: "fold" },
  ],
  spaceName: "the Bike Share space",
};

async function mount(sources: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = Object.fromEntries((init?.body as FormData).entries()) as Record<string, string>;
      if (body.intent === "state") {
        return new Response(
          JSON.stringify({
            context: {
              linkAccess: "Inherit",
              linkPermission: "View",
              inFolder: true,
              page: { workspaceType: "Project", kind: "FreeForm" },
              limited: false,
              containedItems: 0,
              owner: { id: "me", name: "Ada Lovelace", isYou: true },
            },
            shares: [{ id: "s1", principalType: "User", principalId: "u2", permission: "Edit", label: "Grace Hopper" }],
            audience: null,
            inherited: null,
            sources,
          }),
        );
      }
      return new Response(JSON.stringify({ groups: [], members: [] }));
    }),
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(ShareDialog, { page: { id: "d1", title: "Plan", workspaceType: "Project" }, open: true, onClose: () => {} }));
  });
  await act(async () => {});
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const rows = () => Array.from(document.querySelectorAll('[data-testid="share-source"]')).map((el) => el.textContent ?? "");

describe("ShareDialog access sources", () => {
  it("lists who reaches the item through its space and folders, with where each comes from", async () => {
    await mount(SOURCES);
    const listed = rows();
    expect(listed).toHaveLength(3);
    expect(listed[0]).toContain("Bike Share project team");
    expect(listed[0]).toContain("7 people");
    expect(listed[0]).toContain("From the Bike Share space");
    expect(listed[0]).toContain("Can edit");
    expect(listed[2]).toContain("Mary Reed");
    expect(listed[2]).toContain("From folder Research");
    expect(listed[2]).toContain("Can comment");
  });

  it("says where to change an inherited row, and gives it no remove or role menu", async () => {
    await mount(SOURCES);
    const folderRow = document.querySelectorAll('[data-testid="share-source"]')[2];
    expect(folderRow.textContent).toContain("Change it on the folder.");
    expect(folderRow.querySelector("button")).toBeNull();
    expect(document.querySelectorAll('[data-testid="share-source"]')[0].textContent).toContain("Move it to change it.");
  });

  it("marks the owner as the creator and direct shares as shared directly, with their menu and remove", async () => {
    await mount(SOURCES);
    expect(document.body.textContent).toContain("Created this doc");
    expect(document.querySelector('[data-testid="share-direct"]')?.textContent).toBe("Shared directly");
    expect(document.querySelector('button[aria-label="Remove Grace Hopper"]')).not.toBeNull();
  });

  it("explains that the space opens the item to people and how to keep it from them", async () => {
    await mount(SOURCES);
    expect(document.querySelector('[data-testid="share-space-note"]')?.textContent).toBe(
      "Bike Share project team and everyone in the lab can see this because it's in the Bike Share space. To keep it from them, move it to My Drive or to a folder with limited access.",
    );
  });

  it("shows no inherited rows or space note when the server sent none", async () => {
    await mount({ rows: [], spaceName: null });
    expect(rows()).toEqual([]);
    expect(document.querySelector('[data-testid="share-space-note"]')).toBeNull();
  });
});
