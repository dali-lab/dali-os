// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const dialog = vi.hoisted(() => ({ confirm: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => dialog }));

import { TrashPage, goneForGood, insideLabel, trashDriveOptions, trashUrl, type TrashItem } from "~/components/drive/TrashPage";
import { typeInto } from "~/test-utils/render";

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
const onRevalidate = vi.fn();
const onNavigate = vi.fn();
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
        createElement(TrashPage, { scopes, onNavigate, onRevalidate }),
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
    expect(trashDriveOptions([{ id: "mine" }, { id: "core" }, { id: "projects-all" }]).map((o) => o.value)).toEqual(["mine", "core", "projects"]);
    expect(trashDriveOptions([{ id: "lab" }, { id: "mentorship" }]).map((o) => o.value)).toEqual(["lab"]);
    expect(trashDriveOptions([{ id: "shared" }]).map((o) => o.value)).toEqual([]);
  });
});

describe("TrashPage", () => {
  it("tells people when Trash is emptied on its own", async () => {
    await mount();
    expect(text()).toContain("Items in Trash are deleted for good after 30 days.");
  });

  it("says nothing about deleting when automatic cleanup is off", async () => {
    retentionDays = null;
    await mount();
    expect(text()).not.toContain("deleted for good");
  });

  it("shows items deleted together as one row with how many are inside", async () => {
    await mount();
    expect(text()).toContain("Research and 7 items inside");
    expect(text()).toContain("note");
  });

  it("restoring a group says how many came back with it", async () => {
    await mount();
    await click(button("Restore"));
    expect(posts()[0][1].body.get("intent")).toBe("restore");
    expect(toast.success.mock.calls[0][0]).toContain("with 7 items from inside it");
    expect(onRevalidate).toHaveBeenCalled();
  });

  it("deleting a group for good warns about what is inside it", async () => {
    await mount();
    await click(document.body.querySelector("[aria-label='Actions for Research']")!);
    await click(document.body.querySelector("[role='menuitem']")!);
    expect(dialog.confirm.mock.calls[0][0].description).toContain("7 items inside it");
  });

  it("shows the server's reason when a delete is refused, not a generic message", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) =>
      init?.method === "POST" ? respond({ error: "This folder holds a form. Delete the form first." }, false, 409) : respond({ items: listed, nextCursor: null }),
    );
    await mount();
    await click(document.body.querySelector("[aria-label='Actions for Research']")!);
    await click(document.body.querySelector("[role='menuitem']")!);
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
    expect(dialog.confirm.mock.calls[1][0]).toMatchObject({ title: "Empty trash?", tone: "destructive" });
    expect(posts()[0][1].body.get("intent")).toBe("empty");
    expect(posts()[0][1].body.has("drive")).toBe(false);
    expect(toast.success).toHaveBeenCalledWith("Deleted 9 items for good");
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
    expect(document.body.querySelector("[data-empty-state-art]")).not.toBeNull();
    expect(text()).toContain("Trash is empty");
    expect(byTestId("trash-empty").getAttribute("aria-disabled")).toBe("true");
    await click(byTestId("trash-empty"));
    expect(dialog.confirm).not.toHaveBeenCalled();
  });

  it("offers a drive filter and starts on every drive", async () => {
    await mount();
    expect(byTestId("trash-filters")).not.toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/drive/trash");
  });

  it("says when each item goes for good, and leaves the column out when nothing is cleaned up", async () => {
    expect(goneForGood("2026-12-01T00:00:00.000Z", 30)).toBe("2026-12-31T00:00:00.000Z");
    await mount();
    expect([...document.body.querySelectorAll("th")].map((h) => h.textContent)).toEqual(["Name", "Was in", "Deleted", "Gone for good", "Actions"]);
    act(() => root.unmount());
    container.remove();
    retentionDays = null;
    await mount();
    expect([...document.body.querySelectorAll("th")].map((h) => h.textContent)).toEqual(["Name", "Was in", "Deleted", "Actions"]);
  });

  it("names the folder an item was in as a link, or its drive when that isn't loaded", async () => {
    listed = [item("note", { parentFolderId: "f1" }), item("plan", { drive: "mine" })];
    await mount([{ id: "lab", label: "Lab", items: [{ id: "f1", title: "Minutes", parentFolderId: null }] }] as never);
    expect(byTestId("trash-item-plan").textContent).toContain("My Drive");
    await click(byTestId("trash-item-note").querySelectorAll("[data-testid='drive-location-crumb']")[1]);
    expect(onNavigate).toHaveBeenCalledWith("lab", "f1");
  });

  it("searches by name and offers to clear a search that finds nothing", async () => {
    await mount();
    const search = document.body.querySelector<HTMLInputElement>("input[aria-label='Search Trash']")!;
    typeInto(search, "rese");
    expect(byTestId("trash-item-research")).not.toBeNull();
    expect(byTestId("trash-item-note")).toBeNull();
    typeInto(search, "zzz");
    expect(text()).toContain("Nothing in Trash matches");
    await click(button("Clear filters"));
    expect(byTestId("trash-item-note")).not.toBeNull();
  });

  it("asks to load more instead of showing an empty table when a search misses what is loaded", async () => {
    fetchMock.mockResolvedValue(respond({ items: listed, nextCursor: "c1", retentionDays }));
    await mount();
    expect(document.querySelector("table")).not.toBeNull();
    await act(async () => typeInto(document.querySelector("input")!, "zzz"));
    expect(document.querySelector("table")).toBeNull();
    expect(text()).toContain("Nothing matches so far. Load more to keep looking.");
    expect(button("Load more")).toBeTruthy();
  });
});

describe("TrashPage: where an item was", () => {
  it("names the project or course it was in", async () => {
    listed = [item("plan", { drive: "project:p1", driveName: "Bike Share" }), item("sheet", { drive: "education:o1", driveName: "Intro to Design" })];
    await mount();
    expect(byTestId("trash-item-plan").textContent).toContain("Bike Share");
    expect(byTestId("trash-item-sheet").textContent).toContain("Intro to Design");
  });

  it("falls back to Projects when the project has no name to show", async () => {
    listed = [item("plan", { drive: "project:p1" })];
    await mount();
    expect(byTestId("trash-item-plan").textContent).toContain("Projects");
  });
});

describe("TrashPage: when the connection drops", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async (_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return respond({ items: listed, nextCursor: null, retentionDays });
    });
  });

  it("says a restore failed and keeps the row", async () => {
    await mount();
    await click(button("Restore"));
    expect(toast.error).toHaveBeenCalledWith("Couldn't restore");
    expect(byTestId("trash-item-research")).toBeTruthy();
  });

  it("says a delete failed", async () => {
    await mount();
    await click(document.body.querySelector("[aria-label='Actions for Research']")!);
    await click(document.body.querySelector("[role='menuitem']")!);
    expect(toast.error).toHaveBeenCalledWith("Couldn't delete");
  });

  it("says emptying failed", async () => {
    await mount();
    await click(button("Empty"));
    expect(toast.error).toHaveBeenCalledWith("Couldn't empty Trash");
  });
});
