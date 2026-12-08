// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { TrashPanel, insideLabel, trashDriveOptions, trashUrl, type TrashItem } from "~/components/drive/TrashPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = (id: string, over: Partial<TrashItem> = {}): TrashItem => ({
  id,
  type: "doc",
  title: id,
  parentFolderId: null,
  archivedAt: "2026-12-01T00:00:00.000Z",
  inside: 0,
  drive: "lab",
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
const dialog = { confirm: vi.fn() };
const onRevalidate = vi.fn();
let listed: TrashItem[] = [];
let retentionDays: number | null = 30;

const respond = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body, clone() { return this; } });
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");

beforeEach(() => {
  vi.clearAllMocks();
  retentionDays = 30;
  listed = [item("research", { type: "folder", title: "Research", inside: 7 }), item("note")];
  dialog.confirm.mockResolvedValue(true);
  fetchMock.mockImplementation(async (url: string, init?: { method?: string }) =>
    init?.method === "POST" ? respond({ ok: true }) : respond({ items: listed, nextCursor: null, retentionDays }),
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  root = undefined as never;
  vi.unstubAllGlobals();
});

async function mount(scopes = [{ id: "mine" }, { id: "lab" }, { id: "projects" }] as never) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(TrashPanel, { scopes, onNavigate: vi.fn(), onClose: vi.fn(), onRevalidate, dialog: dialog as never, toast: toast as never }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
}
const text = () => document.body.textContent ?? "";
const byTestId = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes(label) || b.title === label)!;

describe("trash helpers", () => {
  it("labels items trashed together with a count", () => {
    expect(insideLabel({ title: "Research", inside: 7 })).toBe("Research and 7 items inside");
    expect(insideLabel({ title: "Plan", inside: 1 })).toBe("Plan and 1 item inside");
    expect(insideLabel({ title: "", inside: 0 })).toBe("Untitled");
  });

  it("builds the list address with a drive and a cursor", () => {
    expect(trashUrl("all")).toBe("/api/drive/trash");
    expect(trashUrl("project:p1", "c1")).toBe("/api/drive/trash?drive=project%3Ap1&cursor=c1");
  });

  it("offers only the drives the viewer has", () => {
    expect(trashDriveOptions([{ id: "mine" }, { id: "core" }, { id: "projects-all" }]).map((o) => o.value)).toEqual(["all", "mine", "core", "projects"]);
    expect(trashDriveOptions([{ id: "lab" }, { id: "mentorship" }]).map((o) => o.value)).toEqual(["all", "lab"]);
    expect(trashDriveOptions([{ id: "shared" }]).map((o) => o.value)).toEqual(["all"]);
  });
});

describe("TrashPanel", () => {
  it("tells people when Trash is emptied on its own", async () => {
    await mount();
    expect(text()).toContain("Items in Trash are deleted after 30 days.");
  });

  it("says nothing about deleting when automatic cleanup is off", async () => {
    retentionDays = null;
    await mount();
    expect(text()).not.toContain("deleted after");
  });

  it("shows items deleted together as one row with how many are inside", async () => {
    await mount();
    expect(text()).toContain("Research and 7 items inside");
    expect(text()).toContain("note");
  });

  it("restoring a group says how many came back with it", async () => {
    await mount();
    await click(document.body.querySelectorAll<HTMLElement>("button[title='Restore']")[0]);
    expect(posts()[0][1].body.get("intent")).toBe("restore");
    expect(toast.success.mock.calls[0][0]).toContain("with 7 items from inside it");
    expect(onRevalidate).toHaveBeenCalled();
  });

  it("deleting a group for good warns about what is inside it", async () => {
    await mount();
    await click(document.body.querySelectorAll<HTMLElement>("button[title='Delete permanently']")[0]);
    expect(dialog.confirm.mock.calls[0][0].description).toContain("7 items inside it");
  });

  it("shows the server's reason when a delete is refused, not a generic message", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) =>
      init?.method === "POST" ? respond({ error: "This folder holds a form. Delete the form first." }, false, 409) : respond({ items: listed, nextCursor: null }),
    );
    await mount();
    await click(document.body.querySelectorAll<HTMLElement>("button[title='Delete permanently']")[0]);
    expect(toast.error).toHaveBeenCalledWith("This folder holds a form. Delete the form first.");
  });

  it("empties Trash only after a confirm, then lists again", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) =>
      init?.method === "POST" ? respond({ ok: true, purged: 2, items: 9, skipped: 0, reason: null, more: false }) : respond({ items: listed, nextCursor: null }),
    );
    dialog.confirm.mockResolvedValueOnce(false);
    await mount();
    await click(byTestId("trash-empty"));
    expect(posts()).toHaveLength(0);
    await click(byTestId("trash-empty"));
    expect(dialog.confirm.mock.calls[1][0]).toMatchObject({ title: "Empty Trash?", tone: "destructive" });
    expect(posts()[0][1].body.get("intent")).toBe("empty");
    expect(posts()[0][1].body.has("drive")).toBe(false);
    expect(toast.success).toHaveBeenCalledWith("Deleted 9 items permanently");
    const lists = fetchMock.mock.calls.filter(([, init]) => !init?.method);
    expect(lists).toHaveLength(2);
  });

  it("says what could not be deleted when emptying", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) =>
      init?.method === "POST"
        ? respond({ ok: true, purged: 0, items: 0, skipped: 1, reason: "This folder holds a form. Delete the form first.", more: true })
        : respond({ items: listed, nextCursor: null }),
    );
    await mount();
    await click(byTestId("trash-empty"));
    expect(toast.error).toHaveBeenCalledWith("1 item could not be deleted: This folder holds a form. Delete the form first.");
    expect(toast.info).toHaveBeenCalledWith("There is more in Trash. Empty it again to continue.");
  });

  it("has nothing to empty when Trash is empty", async () => {
    listed = [];
    await mount();
    expect(text()).toContain("Trash is empty.");
    expect((byTestId("trash-empty") as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers a drive filter and starts on every drive", async () => {
    await mount();
    expect(byTestId("trash-drive-filter")).not.toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/drive/trash");
  });
});
