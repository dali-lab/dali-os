// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { typeInto } from "~/test-utils/render";
import { createRoot, type Root } from "react-dom/client";

const confirm = vi.fn();
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

import { ShareDialog } from "~/components/sharing/ShareDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | undefined;
let root: Root | undefined;
let posts: Record<string, string>[];

type StateOverrides = {
  limited?: boolean;
  containedItems?: number;
  kind?: string;
  inherited?: unknown;
  inFolder?: boolean;
  linkAccess?: string;
  folderGeneralAccess?: unknown;
};

function stubFetch(over: StateOverrides = {}) {
  posts = [];
  let limited = over.limited ?? false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = Object.fromEntries((init?.body as FormData).entries()) as Record<string, string>;
      posts.push(body);
      if (body.intent === "folder-limit") {
        limited = body.limited === "true";
        return new Response(JSON.stringify({ ok: true, limited }));
      }
      if (body.intent === "state") {
        return new Response(
          JSON.stringify({
            context: {
              linkAccess: over.linkAccess ?? "LabMembers",
              linkPermission: "View",
              inFolder: over.inFolder ?? false,
              folderGeneralAccess: over.folderGeneralAccess ?? null,
              effectiveGeneralAccess: over.folderGeneralAccess ?? { linkAccess: "LabMembers", linkPermission: "View" },
              page: { workspaceType: "Lab", kind: over.kind ?? "Folder" },
              limited,
              containedItems: over.containedItems ?? 3,
              owner: null,
            },
            shares: [{ id: "s1", principalType: "Group", principalId: "g1", permission: "Edit", label: "Core" }],
            audience: null,
            inherited: over.inherited ?? null,
          }),
        );
      }
      return new Response(JSON.stringify({ groups: [], members: [] }));
    }),
  );
}

async function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      createElement(ShareDialog, {
        page: { id: "f1", title: "Research", workspaceType: "Lab" },
        open: true,
        onClose: () => {},
      }),
    );
  });
  await act(async () => {});
}

const toggle = () => document.querySelector('input[role="switch"]') as HTMLInputElement | null;
const click = async (el: Element | null | undefined) => {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};
const text = () => document.body.textContent ?? "";
const limitPosts = () => posts.filter((p) => p.intent === "folder-limit");

beforeEach(() => {
  confirm.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.unstubAllGlobals();
});

describe("ShareDialog limit access", () => {
  it("shows one Limit access switch on a folder, and no folder access picker", async () => {
    stubFetch();
    await mount();
    expect(document.querySelectorAll('input[role="switch"]')).toHaveLength(1);
    expect(text()).toContain("Limit access");
    expect(text()).not.toContain("Folder access");
    expect(text()).not.toContain("Inherit from parent");
    expect(toggle()!.checked).toBe(false);
  });

  it("has no switch on a document", async () => {
    stubFetch({ kind: "FreeForm" });
    await mount();
    expect(toggle()).toBeNull();
    expect(text()).not.toContain("Limit access");
  });

  it("asks first, naming how many items are inside, and applies nothing until confirmed", async () => {
    stubFetch({ containedItems: 12 });
    confirm.mockResolvedValue(false);
    await mount();
    await click(toggle());
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0].description).toContain("12 items inside will be affected");
    expect(limitPosts()).toHaveLength(0);
    expect(toggle()!.checked).toBe(false);
  });

  it("limits the folder once confirmed", async () => {
    stubFetch({ containedItems: 1 });
    confirm.mockResolvedValue(true);
    await mount();
    await click(toggle());
    expect(confirm.mock.calls[0][0].description).toContain("1 item inside will be affected");
    expect(limitPosts()).toEqual([{ intent: "folder-limit", limited: "true" }]);
    await act(async () => {});
    expect(toggle()!.checked).toBe(true);
  });

  it("asks before lifting a limit, then clears it", async () => {
    stubFetch({ limited: true, containedItems: 0 });
    confirm.mockResolvedValue(true);
    await mount();
    expect(toggle()!.checked).toBe(true);
    await click(toggle());
    expect(confirm.mock.calls[0][0].title).toBe("Remove the limit?");
    expect(confirm.mock.calls[0][0].description).not.toContain("inside will be affected");
    expect(limitPosts()).toEqual([{ intent: "folder-limit", limited: "false" }]);
  });

  it("does not lift the limit when the confirmation is declined", async () => {
    stubFetch({ limited: true });
    confirm.mockResolvedValue(false);
    await mount();
    await click(toggle());
    expect(limitPosts()).toHaveLength(0);
    expect(toggle()!.checked).toBe(true);
  });

  it("replaces General access with a note on a limited folder", async () => {
    stubFetch({ limited: true });
    await mount();
    expect(document.querySelector('[data-testid="share-general-access-ignored"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="General access audience"]')).toBeNull();
  });

  it("replaces General access with a note for an item inside a limited folder", async () => {
    stubFetch({
      kind: "FreeForm",
      inherited: { folderId: "core", title: "Core", scopeKind: "Private", groupName: null, permission: "Edit" },
    });
    await mount();
    expect(text()).toContain("Inherited from folder Core");
    expect(document.querySelector('[data-testid="share-general-access-ignored"]')).not.toBeNull();
  });

  it("keeps General access on an ordinary folder", async () => {
    stubFetch();
    await mount();
    expect(document.querySelector('[aria-label="General access audience"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="share-general-access-ignored"]')).toBeNull();
  });
});

describe("ShareDialog same as folder", () => {
  const options = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent ?? "");
  const audience = () => document.querySelector('[aria-label="General access audience"]') as HTMLElement;

  it("offers Same as folder first inside a folder, with the folder's effect as helper text", async () => {
    stubFetch({
      kind: "FreeForm",
      inFolder: true,
      linkAccess: "Inherit",
      folderGeneralAccess: { linkAccess: "LabMembers", linkPermission: "Edit" },
    });
    await mount();
    expect(audience().textContent).toContain("Same as folder");
    expect(text()).toContain("Same as folder: everyone in the lab can edit");
    await click(audience());
    expect(options()[0]).toContain("Same as folder");
    expect(options()).toHaveLength(4);
  });

  it("describes a restricted folder and a public folder in plain words", async () => {
    stubFetch({ kind: "FreeForm", inFolder: true, linkAccess: "Inherit", folderGeneralAccess: { linkAccess: "Restricted", linkPermission: "View" } });
    await mount();
    expect(text()).toContain("Same as folder: only people you add");
    act(() => root?.unmount());
    container?.remove();
    stubFetch({ kind: "FreeForm", inFolder: true, linkAccess: "Inherit", folderGeneralAccess: { linkAccess: "Public", linkPermission: "View" } });
    await mount();
    expect(text()).toContain("Same as folder: anyone with the link can view");
  });

  it("hides the role menu while the item follows the folder", async () => {
    stubFetch({ kind: "FreeForm", inFolder: true, linkAccess: "Inherit" });
    await mount();
    expect(document.querySelector('[aria-label="General access role"]')).toBeNull();
  });

  it("does not offer it for an item at the top level, or for a form", async () => {
    stubFetch({ kind: "FreeForm", inFolder: false, linkAccess: "Restricted" });
    await mount();
    await click(audience());
    expect(options().join("|")).not.toContain("Same as folder");
    act(() => root?.unmount());
    container?.remove();
    stubFetch({ kind: "Form", inFolder: true, linkAccess: "LabMembers" });
    await mount();
    await click(audience());
    expect(options().join("|")).not.toContain("Same as folder");
  });

  it("choosing an explicit option replaces it", async () => {
    stubFetch({ kind: "FreeForm", inFolder: true, linkAccess: "Inherit" });
    await mount();
    await click(audience());
    const restricted = [...document.querySelectorAll('[role="option"]')].find((o) => (o.textContent ?? "").includes("Only people you add"));
    await click(restricted);
    const post = posts.find((p) => p.intent === "general-access");
    expect(post).toMatchObject({ linkAccess: "Restricted" });
  });

  it("choosing Same as folder posts Inherit", async () => {
    stubFetch({ kind: "FreeForm", inFolder: true, linkAccess: "LabMembers" });
    await mount();
    await click(audience());
    await click([...document.querySelectorAll('[role="option"]')][0]);
    expect(posts.find((p) => p.intent === "general-access")).toMatchObject({ linkAccess: "Inherit" });
  });

  it("says when no one has the name typed, only once the search is back", async () => {
    vi.useFakeTimers();
    stubFetch();
    await mount();
    await act(async () => typeInto(document.querySelector("input")!, "zzz"));
    expect(text()).not.toContain("No one by that name");
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
    expect(text()).toContain("No one by that name");
    vi.useRealTimers();
  });
});
