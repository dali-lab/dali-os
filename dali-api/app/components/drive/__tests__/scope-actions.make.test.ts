import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/components/notebooks/notebook-requests", () => ({ notebookRequest: vi.fn(), sendJson: vi.fn() }));
vi.mock("~/components/drive/trash-batch", () => ({ runTrash: vi.fn() }));

import type { DriveItem } from "~/drive/lib/drive.server";
import { makeScopeActions } from "../scope-actions";

const item = (type: string, id: string, parentFolderId: string | null = null): DriveItem =>
  ({ type, id, title: `T ${id}`, parentFolderId, iconEmoji: null, updatedAt: new Date(), href: "/x" }) as DriveItem;

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function actionsFor(scope: Record<string, unknown>, currentFolderId: string | null = null, dialog: Record<string, unknown> = {}) {
  const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  const actions = makeScopeActions({
    scope: { label: "x", iconEmoji: null, items: [], ...scope } as never,
    currentFolderId,
    dialog: { prompt: vi.fn(), confirm: vi.fn(), ...dialog } as never,
    toast: toast as never,
    revalidate: vi.fn(),
    onCreated: vi.fn(),
    hiding: { hide: vi.fn() } as never,
    history: {} as never,
  });
  return { actions, toast };
}

const sent = (n = 0) => ({ url: fetchMock.mock.calls[n][0], body: JSON.parse(fetchMock.mock.calls[n][1].body) });

describe("performMove goes through the one move route", () => {
  it("names the Lab drive for a top-level move in Lab", async () => {
    await actionsFor({ id: "lab" }).actions.performMove(item("doc", "d1", "f1"), null);
    expect(sent()).toEqual({
      url: "/api/drive/move",
      body: { itemType: "page", itemId: "d1", destFolderPageId: null, destDrive: { workspaceType: "Lab", workspaceId: null } },
    });
  });

  it("names the project for a top-level move in a project, and sends files the same way", async () => {
    await actionsFor({ id: "proj-1" }).actions.performMove(item("file", "f1", "f1"), null);
    expect(sent().body).toEqual({
      itemType: "file",
      itemId: "f1",
      destFolderPageId: null,
      destDrive: { workspaceType: "Project", workspaceId: "proj-1" },
    });
  });

  it("sends only the folder for a move into a folder, since the folder carries its drive", async () => {
    await actionsFor({ id: "lab" }).actions.performMove(item("form", "fm1"), "f2");
    expect(sent().body).toEqual({ itemType: "form", itemId: "fm1", destFolderPageId: "f2" });
  });

  it("moves to the top of My Drive with no drive named", async () => {
    await actionsFor({ id: "mine" }).actions.performMove(item("doc", "d1", "f1"), null);
    expect(sent().body).toEqual({ itemType: "page", itemId: "d1", destFolderPageId: null });
  });

  it("keeps a Core move inside the Core root folder", async () => {
    await actionsFor({ id: "core", rootFolderId: "core-root" }).actions.performMove(item("doc", "d1"), null);
    expect(sent().body).toEqual({ itemType: "page", itemId: "d1", destFolderPageId: "core-root" });
  });

  it("resolves the project in the Projects group and treats the project folder as the top level", async () => {
    const items = [item("folder", "p1"), item("folder", "sub", "p1")];
    const { actions } = actionsFor({ id: "projects", items });
    await actions.performMove(item("doc", "d1"), "p1");
    await actions.performMove(item("doc", "d1"), "sub");
    expect(sent(0).body).toEqual({
      itemType: "page",
      itemId: "d1",
      destFolderPageId: null,
      destDrive: { workspaceType: "Project", workspaceId: "p1" },
    });
    expect(sent(1).body).toEqual({ itemType: "page", itemId: "d1", destFolderPageId: "sub" });
  });

  it("refuses a drop at the top of the Projects group with the reason, without sending anything", async () => {
    const onError = vi.fn();
    const ok = await actionsFor({ id: "projects", items: [] }).actions.performMove(item("doc", "d1"), null, { onError });
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledWith("Open a project first");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes on the server's reason", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "Core items stay in Core" }), { status: 400 }));
    const onError = vi.fn();
    expect(await actionsFor({ id: "lab" }).actions.performMove(item("file", "f1"), "f2", { onError })).toBe(false);
    expect(onError).toHaveBeenCalledWith("Core items stay in Core");
  });
});

describe("rename and delete go through the one items route", () => {
  it.each([
    ["doc", "page"],
    ["folder", "page"],
    ["file", "file"],
    ["form", "form"],
  ])("renames a %s as a %s item", async (type, itemType) => {
    const { actions, toast } = actionsFor({ id: "lab" }, null, { prompt: vi.fn(async () => " New name ") });
    await actions.rename(item(type, "x1"));
    expect(sent()).toEqual({
      url: "/api/drive/items",
      body: { action: "rename", item: { type: itemType, id: "x1" }, title: "New name" },
    });
    expect(toast.success).toHaveBeenCalledWith("Renamed");
  });

  it("shows the server's reason when a rename is refused", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "You can't edit this file" }), { status: 403 }));
    const { actions, toast } = actionsFor({ id: "lab" }, null, { prompt: vi.fn(async () => "Other") });
    await actions.rename(item("file", "x1"));
    expect(toast.error).toHaveBeenCalledWith("You can't edit this file");
  });

  it.each([
    ["doc", "page"],
    ["folder", "page"],
    ["file", "file"],
    ["form", "form"],
  ])("trashes a %s as a %s item, for My Drive too", async (type, itemType) => {
    for (const scope of ["lab", "mine"]) {
      fetchMock.mockClear();
      await actionsFor({ id: scope }).actions.deleteItem(item(type, "x1"));
      expect(sent()).toEqual({ url: "/api/drive/items", body: { action: "trash", item: { type: itemType, id: "x1" } } });
    }
  });

  it("does not offer to trash agreements and rubrics", async () => {
    const res = await actionsFor({ id: "core" }).actions.deleteItem(item("agreement", "a1"));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("creating at the top of a group", () => {
  it("says to open a project instead of failing without a reason", async () => {
    const { actions, toast } = actionsFor({ id: "projects", items: [] }, null, { prompt: vi.fn(async () => "Plans") });
    await actions.createDoc();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Open a project first");
  });

  it("says to open a course at the top of Education", async () => {
    const { actions, toast } = actionsFor({ id: "education", items: [] }, null, { prompt: vi.fn(async () => "Plans") });
    await actions.createFolder();
    expect(toast.error).toHaveBeenCalledWith("Open a course first");
  });
});
