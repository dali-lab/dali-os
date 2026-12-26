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

function actionsFor(scope: Record<string, unknown>, currentFolderId: string | null = null) {
  const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  const onCreated = vi.fn();
  const onOpen = vi.fn();
  const actions = makeScopeActions({
    scope: { label: "x", iconEmoji: null, items: [], ...scope } as never,
    currentFolderId,
    toast: toast as never,
    driveNameOf: () => "Lab-wide",
    revalidate: vi.fn(),
    onCreated,
    onOpen,
    hiding: { hide: vi.fn() } as never,
    history: {} as never,
  });
  return { actions, toast, onCreated, onOpen };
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
    const { actions, toast } = actionsFor({ id: "lab" });
    await actions.rename(item(type, "x1"), " New name ");
    expect(sent()).toEqual({
      url: "/api/drive/items",
      body: { action: "rename", item: { type: itemType, id: "x1" }, title: "New name" },
    });
    expect(toast.success).toHaveBeenCalledWith("Renamed to “New name”");
  });

  it("says the name the server settled on when it had to number it", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, title: "Plans 2" })));
    const { actions, toast } = actionsFor({ id: "lab" });
    await actions.rename(item("doc", "x1"), "Plans");
    expect(toast.success).toHaveBeenCalledWith("Renamed to “Plans 2”");
  });

  it("sends nothing for an empty or unchanged name", async () => {
    const { actions } = actionsFor({ id: "lab" });
    await actions.rename(item("doc", "x1"), "   ");
    await actions.rename(item("doc", "x1"), "T x1");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the server's reason when a rename is refused", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "You can't edit this file" }), { status: 403 }));
    const { actions, toast } = actionsFor({ id: "lab" });
    await actions.rename(item("file", "x1"), "Other");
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
    const { actions, toast } = actionsFor({ id: "projects", items: [] });
    await actions.createDoc();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Open a project first");
  });

  it("says to open a course at the top of Education", async () => {
    const { actions, toast } = actionsFor({ id: "education", items: [] });
    await actions.createFolder();
    expect(toast.error).toHaveBeenCalledWith("Open a course first");
  });
});

describe("creating without a naming step", () => {
  const created = (id: string) => fetchMock.mockResolvedValue(new Response(JSON.stringify({ id, title: "Untitled 2" })));

  it("creates Untitled in the current folder and opens it", async () => {
    created("d9");
    const { actions, onOpen, onCreated } = actionsFor({ id: "lab" }, "fold");
    await actions.createDoc();
    expect(sent()).toEqual({ url: "/api/lab-documents", body: { title: "Untitled", kind: "FreeForm", parentPageId: "fold" } });
    expect(onOpen).toHaveBeenCalledWith("/documents/d9");
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("creates in the Core drive under its root folder and opens it", async () => {
    created("c1");
    const { actions, onOpen } = actionsFor({ id: "core", rootFolderId: "core-root" });
    await actions.createDoc();
    expect(sent()).toEqual({ url: "/api/lab-documents", body: { title: "Untitled", kind: "FreeForm", parentPageId: "core-root" } });
    expect(onOpen).toHaveBeenCalledWith("/documents/c1");
  });

  it("opens a whiteboard and a deck at their own addresses", async () => {
    created("w1");
    const board = actionsFor({ id: "lab" });
    await board.actions.createWhiteboard();
    expect(board.onOpen).toHaveBeenCalledWith("/whiteboard/w1");
    created("s1");
    const deck = actionsFor({ id: "lab" });
    expect(await deck.actions.createSlides()).toBe("s1");
    expect(deck.onOpen).toHaveBeenCalledWith("/slides/s1");
  });

  it("creates a deck from a template or import under the given name without opening it", async () => {
    created("s2");
    const { actions, onOpen } = actionsFor({ id: "lab" });
    expect(await actions.createSlides("Kickoff")).toBe("s2");
    expect(sent().body).toMatchObject({ title: "Kickoff", kind: "Slides" });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("creates New folder and asks the browser to start renaming it", async () => {
    created("f9");
    const { actions, onCreated, onOpen } = actionsFor({ id: "lab" });
    await actions.createFolder();
    expect(sent().body).toMatchObject({ title: "New folder", kind: "Folder" });
    expect(onCreated).toHaveBeenCalledWith("f9", { rename: true });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("shows the server's reason and opens nothing when the create is refused", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "Alumni can't add to the lab Drive" }), { status: 403 }));
    const { actions, toast, onOpen } = actionsFor({ id: "lab" });
    await actions.createDoc();
    expect(toast.error).toHaveBeenCalledWith("Alumni can't add to the lab Drive");
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("delete has no confirm", () => {
  it("trashes straight away and gives the drive namer to the Undo", async () => {
    const { runTrash } = await import("~/components/drive/trash-batch");
    const { actions } = actionsFor({ id: "lab" });
    await actions.remove(item("doc", "d1"));
    expect(runTrash).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ id: "d1" })], driveName: expect.any(Function) }));
  });
});

describe("a move that did nothing", () => {
  it("reports it as not moved when the server left the item in place", async () => {
    const place = { workspaceType: "Lab", workspaceId: null, parentPageId: "f1" };
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, moved: { from: place, to: place, workspaceChanged: false, renamedTo: null } })));
    const onError = vi.fn();
    expect(await actionsFor({ id: "lab" }).actions.performMove(item("doc", "d1", "f1"), "f1", { onError })).toBe(false);
    expect(onError).toHaveBeenCalledWith("It's already there");
  });

  it("hands over the new name when the server numbered it", async () => {
    const from = { workspaceType: "Lab", workspaceId: null, parentPageId: null };
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, moved: { from, to: { ...from, parentPageId: "f2" }, workspaceChanged: false, renamedTo: "Report 2" } })));
    const onMoved = vi.fn();
    expect(await actionsFor({ id: "lab" }).actions.performMove(item("doc", "d1"), "f2", { onMoved })).toBe(true);
    expect(onMoved).toHaveBeenCalledWith(expect.objectContaining({ id: "d1" }), expect.objectContaining({ renamedTo: "Report 2" }));
  });
});

describe("when the connection drops", () => {
  beforeEach(() => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
  });

  it("says a new document or folder couldn't be made", async () => {
    const { actions, toast, onCreated, onOpen } = actionsFor({ id: "lab" });
    await actions.createDoc();
    await actions.createFolder();
    expect(toast.error).toHaveBeenCalledTimes(2);
    for (const [message] of toast.error.mock.calls) expect(message).toMatch(/^Couldn't create/);
    expect(onCreated).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("says a rename failed, for a page and for an agreement", async () => {
    const { actions, toast } = actionsFor({ id: "lab" });
    await actions.rename(item("doc", "d1"), "New name");
    await actions.rename(item("agreement", "a1"), "New name");
    expect(toast.error.mock.calls).toEqual([["Couldn't rename"], ["Couldn't rename"]]);
  });

  it("reports a move that did not go through", async () => {
    await expect(actionsFor({ id: "lab" }).actions.performMove(item("doc", "d1", "f1"), null)).resolves.toBe(false);
  });
});
