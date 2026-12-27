// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { driveHomeOf, ItemMenu } from "~/components/drive/ItemMenu";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const doc = { id: "p1", title: "Kickoff", type: "doc" as const, workspaceType: "Project", workspaceId: "atlas" };
let container: HTMLDivElement;
let root: Root;
let replies: Record<string, Response>;
const calls: { url: string; body: unknown }[] = [];

beforeEach(() => {
  calls.length = 0;
  replies = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body ? Object.fromEntries(init.body as FormData) : null });
      return replies[url]?.clone() ?? Response.json({ ok: true });
    }),
  );
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Where() {
  const { pathname, search } = useLocation();
  return createElement("output", null, pathname + search);
}

async function mount(props: Partial<Parameters<typeof ItemMenu>[0]> = {}, at = "/documents/p1") {
  const page = createElement(ItemMenu, { item: doc, noun: "document", canManage: true, copyKind: "FreeForm", ...props });
  const element = createElement(
    ToastProvider,
    null,
    createElement(
      DialogProvider,
      null,
      createElement(PageBarSlotProvider, { children: [createElement(OverflowMenu, { key: "m", shellItems: [] }), createElement("div", { key: "p" }, page), createElement(Where, { key: "w" })] }),
    ),
  );
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(createElement(RouterProvider, { router: createMemoryRouter([{ path: "*", element }], { initialEntries: [at] }) })));
}
const where = () => container.querySelector("output")!.textContent;
const click = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => void el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
};
const open = async () => {
  await click(container.querySelector("[aria-label='More actions']"));
  return [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")];
};
const pick = async (label: string) => click((await open()).find((r) => r.textContent === label));
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent === label);

describe("ItemMenu", () => {
  it("has the same rows in the same order for anything opened from Drive", async () => {
    await mount();
    expect((await open()).map((r) => r.textContent)).toEqual(["Duplicate", "Move to…", "Show in Drive", "Delete document"]);
  });

  it("leaves moving and deleting out for someone who can't manage it", async () => {
    await mount({ canManage: false });
    expect((await open()).map((r) => r.textContent)).toEqual(["Duplicate", "Show in Drive"]);
  });

  it("opens the copy in its own editor", async () => {
    replies["/api/pages/p1/duplicate"] = Response.json({ id: "p2" });
    await mount({ copyKind: "Slides" });
    await pick("Duplicate");
    expect(where()).toBe("/slides/p2");
    expect(document.body.textContent).not.toContain("My Drive");
  });

  it("says when the copy went to My Drive", async () => {
    replies["/api/pages/p1/duplicate"] = Response.json({ id: "p2", inMyDrive: true });
    await mount();
    await pick("Duplicate");
    expect(where()).toBe("/documents/p2");
    expect(document.body.textContent).toContain("The copy is in your My Drive");
  });

  it("says why a copy failed and stays", async () => {
    replies["/api/pages/p1/duplicate"] = Response.json({ error: "Permission denied" }, { status: 403 });
    await mount();
    await pick("Duplicate");
    expect(document.body.textContent).toContain("Permission denied");
    expect(where()).toBe("/documents/p1");
  });

  it("deletes to Trash, goes to where it was filed, and Undo brings it back", async () => {
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, pathname: "/documents/p1", search: "?tab=notes" } as Location);
    await mount();
    await pick("Delete document");
    expect(calls).toEqual([{ url: "/api/drive/items", body: { action: "trash", item: { type: "page", id: "p1" } } }]);
    expect(where()).toBe("/drive?scope=projects&folder=atlas");
    expect(document.body.textContent).toContain("Moved “Kickoff” to Trash");
    await click(button("Undo"));
    expect(calls[1]).toEqual({ url: "/api/drive/trash", body: { intent: "restore", type: "doc", id: "p1" } });
    expect(where()).toBe("/documents/p1?tab=notes");
    vi.restoreAllMocks();
  });

  it("deletes a document open in the side panel by closing the panel, and Undo leaves both page and panel alone", async () => {
    await mount({}, "/projects/atlas?tab=board&side=doc:p1");
    await pick("Delete document");
    expect(where()).toBe("/projects/atlas?tab=board");
    await click(button("Undo"));
    expect(calls[1]).toEqual({ url: "/api/drive/trash", body: { intent: "restore", type: "doc", id: "p1" } });
    expect(document.body.textContent).toContain("Kickoff");
    expect(where()).toBe("/projects/atlas?tab=board");
  });

  it("still leaves the page when a different document is in the side panel", async () => {
    await mount({}, "/documents/p1?side=doc:p2");
    await pick("Delete document");
    expect(where()).toBe("/drive?scope=projects&folder=atlas");
  });

  it("stays and says why when the server refuses the delete", async () => {
    replies["/api/drive/items"] = Response.json({ error: "Fall hiring uses this form" }, { status: 409 });
    await mount({ item: { ...doc, type: "form" }, noun: "form", copyKind: undefined });
    await pick("Delete form");
    expect(document.body.textContent).toContain("Fall hiring uses this form");
    expect(where()).toBe("/documents/p1");
  });

  it("asks first when more than the item stops working", async () => {
    await mount({ askFirst: "Its link stops working." });
    await pick("Delete document");
    expect(calls).toEqual([]);
    await click(button("Delete"));
    expect(calls).toHaveLength(1);
  });
});

describe("driveHomeOf", () => {
  it("names the space an item is filed in", () => {
    expect(driveHomeOf({ workspaceType: "Lab" })).toBe("/drive?scope=lab");
    expect(driveHomeOf({ workspaceType: "Member", workspaceId: "u1" })).toBe("/drive?scope=mine");
    expect(driveHomeOf({ workspaceType: "Core" })).toBe("/drive?scope=core");
  });
});
