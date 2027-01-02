// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { useDriveHubMoves, type DriveHubMovesOptions } from "~/components/drive/use-drive-hub-moves";
import type { DriveItem } from "~/drive/lib/drive.server";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import { renderHook } from "./render-hook";

const at = new Date("2026-01-01T00:00:00Z");
const doc = (id: string, parentFolderId: string | null = null): DriveItem =>
  ({ type: "doc", id, title: `Doc ${id}`, parentFolderId, iconEmoji: null, updatedAt: at, href: `/documents/${id}` }) as DriveItem;
const folder = (id: string): DriveItem => ({ ...doc(id), type: "folder", title: `Folder ${id}` }) as DriveItem;

const lab: DriveTreeScope = { id: "lab", label: "Lab-wide", iconEmoji: null, items: [doc("a"), doc("b"), doc("c"), folder("f1")] };
const core: DriveTreeScope = { id: "core", label: "Core", iconEmoji: null, items: [folder("cf")] };
const shared: DriveTreeScope = { id: "shared", label: "Shared with me", iconEmoji: null, items: [] };

const fetchMock = vi.fn();
type Preview = { changes: boolean; crossSpace: boolean; gains: { label: string; count?: number }[]; loses: { label: string; count?: number }[]; keeps: { label: string }[] };
const NO_CHANGE: Preview = { changes: false, crossSpace: false, gains: [], loses: [], keeps: [{ label: "You" }] };
const CHANGE: Preview = {
  changes: true,
  crossSpace: true,
  gains: [{ label: "Core", count: 12 }],
  loses: [{ label: "Everyone in the lab" }],
  keeps: [{ label: "You" }],
};
let previewAnswer: Preview | null = NO_CHANGE;
beforeEach(() => {
  fetchMock.mockReset();
  previewAnswer = NO_CHANGE;
  fetchMock.mockImplementation(async (_url: string, init?: { body?: string }) => {
    const preview = init?.body && JSON.parse(init.body).preview;
    if (preview) return previewAnswer ? { ok: true, json: async () => previewAnswer } : { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => ({}) };
  });
  vi.stubGlobal("fetch", fetchMock);
});
const moveCalls = () => fetchMock.mock.calls.filter(([, init]) => !JSON.parse(init.body).preview);
const previewCalls = () => fetchMock.mock.calls.filter(([, init]) => JSON.parse(init.body).preview);
afterEach(() => {
  vi.unstubAllGlobals();
  mounted.splice(0).forEach((u) => u());
});
const mounted: Array<() => void> = [];

function setup(over: Partial<DriveHubMovesOptions> = {}, confirm = true) {
  const performMove = vi.fn(async () => true);
  const calls = {
    confirm: vi.fn(async (_opts: unknown) => confirm),
    info: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    revalidate: vi.fn(),
    hide: vi.fn(() => ({ settle: vi.fn() })),
    record: vi.fn((e) => e),
    undoEntry: vi.fn(),
    performMove,
    addFavorites: vi.fn(),
  };
  const scopeActionsMap = new Map([["lab", { performMove } as never]]);
  const options: DriveHubMovesOptions = {
    driveScopes: [lab, core, shared],
    viewerId: "u1",
    effectiveScopeId: "lab",
    scopeActionsMap,
    scopeActionsRef: { current: scopeActionsMap },
    dialog: { confirm: calls.confirm } as never,
    toast: { info: calls.info, error: calls.error, success: calls.success } as never,
    history: { record: calls.record, undoEntry: calls.undoEntry } as never,
    revalidate: calls.revalidate,
    pendingHidden: { ids: new Set(), hide: calls.hide },
    addFavorites: calls.addFavorites,
    ...over,
  };
  const hook = renderHook(useDriveHubMoves, { initialProps: options });
  mounted.push(hook.unmount);
  return { calls, result: hook.result };
}

describe("useDriveHubMoves: same-drive drop", () => {
  it("moves each item into the folder and reports once", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.onMove("lab", [lab.items[0], lab.items[1]], "f1"));
    expect(calls.performMove).toHaveBeenCalledTimes(2);
    expect(calls.performMove.mock.calls[0].slice(0, 2)).toEqual([lab.items[0], "f1"]);
    expect(calls.info).toHaveBeenCalledTimes(1);
    expect(calls.revalidate).toHaveBeenCalledTimes(1);
    expect(calls.revalidate).toHaveBeenCalledWith(["lab", "lab"]);
    expect(calls.record).toHaveBeenCalledTimes(1);
  });

  it("does nothing for an empty drop or a drive with no actions", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.onMove("lab", [], "f1"));
    await act(async () => result.current.onMove("core", [lab.items[0]], null));
    expect(calls.performMove).not.toHaveBeenCalled();
    expect(calls.info).not.toHaveBeenCalled();
  });

  it("says so when nothing could move, with the server's reason for a single item", async () => {
    const performMove = vi.fn(async (_i: DriveItem, _d: string | null, opts?: { onError?: (m: string) => void }) => {
      opts?.onError?.("Not allowed here");
      return false;
    });
    const map = new Map([["lab", { performMove } as never]]);
    const { calls, result } = setup({ scopeActionsMap: map, scopeActionsRef: { current: map } });
    await act(async () => result.current.onMove("lab", [lab.items[0]], "f1"));
    expect(calls.error).toHaveBeenCalledWith("Not allowed here");
    expect(calls.record).not.toHaveBeenCalled();
  });
});

describe("useDriveHubMoves: cross-drive move", () => {
  it("moves at once with an Undo, and no confirm, when who can see the items does not change", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0], lab.items[1], lab.items[2]]));
    expect(calls.confirm).not.toHaveBeenCalled();
    expect(previewCalls()).toHaveLength(1);
    expect(moveCalls()).toHaveLength(3);
    expect(calls.info).toHaveBeenCalledTimes(1);
    expect(calls.info.mock.calls[0][1].actions[0].label).toBe("Undo");
    expect(calls.revalidate).toHaveBeenCalledTimes(1);
  });

  it("refetches only the drive the items left and the one they landed in", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]]));
    expect(calls.revalidate).toHaveBeenCalledWith(["lab", "core"]);
  });

  it("asks once, with one combined preview for the selection, when access changes", async () => {
    previewAnswer = CHANGE;
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0], lab.items[1], lab.items[2]]));
    expect(calls.confirm).toHaveBeenCalledTimes(1);
    expect(previewCalls()).toHaveLength(1);
    expect(JSON.parse(previewCalls()[0][1].body).alsoItems).toHaveLength(2);
    expect(calls.confirm.mock.calls[0][0]).toMatchObject({ title: "Move 3 items to Core?", confirmLabel: "Move to Core" });
    expect(moveCalls()).toHaveLength(3);
    expect(calls.info).toHaveBeenCalledTimes(1);
  });

  it("names the item and the destination in the confirm, and passes who gains, loses and keeps access", async () => {
    previewAnswer = CHANGE;
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]]));
    const opts = calls.confirm.mock.calls[0][0] as { title: string; description: { props: { change: Preview } } };
    expect(opts.title).toBe('Move "Doc a" to Core?');
    expect(opts.description.props.change).toEqual(CHANGE);
  });

  it("moves nothing when the confirm is cancelled", async () => {
    previewAnswer = CHANGE;
    const { calls, result } = setup({}, false);
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]]));
    expect(moveCalls()).toHaveLength(0);
    expect(calls.hide).not.toHaveBeenCalled();
    expect(calls.info).not.toHaveBeenCalled();
  });

  it("still asks, in general terms, when the server cannot preview", async () => {
    previewAnswer = null;
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]]));
    expect(calls.confirm).toHaveBeenCalledTimes(1);
    expect(calls.confirm.mock.calls[0][0]).toMatchObject({ description: "Who can see it may change." });
  });

  it("does not ask within one drive when access is unchanged, and says so for an item already there", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "lab", [lab.items[0]]));
    expect(calls.confirm).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls.info).toHaveBeenCalledWith("It's already there");
    const nested = setup();
    await act(async () => nested.result.current.onMoveToScope("lab", "lab", [doc("n", "f1")]));
    expect(nested.calls.confirm).not.toHaveBeenCalled();
    expect(moveCalls()).toHaveLength(1);
  });

  it("leaves items the viewer can only view where they are", async () => {
    const view = { ...lab.items[1], can: { edit: false, organize: false, delete: false, share: false } } as DriveItem;
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0], view]));
    expect(moveCalls()).toHaveLength(1);
    expect(JSON.parse(moveCalls()[0][1].body).itemId).toBe("a");
    expect(calls.info.mock.calls[0][0]).toContain("1 item left where they are");
  });

  it("explains why when nothing selected can be moved", async () => {
    const view = { ...lab.items[1], can: { edit: false, organize: false, delete: false, share: false } } as DriveItem;
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [view]));
    expect(calls.error).toHaveBeenCalledWith("You can view this but not move it");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says the new name when the server numbered a move", async () => {
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => ({
      ok: true,
      clone() {
        return this;
      },
      json: async () =>
        JSON.parse(init.body).preview
          ? NO_CHANGE
          : { ok: true, moved: { from: { workspaceType: "Lab", workspaceId: null, parentPageId: null }, to: { workspaceType: "Lab", workspaceId: null, parentPageId: "cf" }, workspaceChanged: false, renamedTo: "Doc a 2" } },
    }));
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]], "cf"));
    expect(calls.info.mock.calls[0][0]).toBe("Moved “Doc a” to Core ▸ Folder cf as “Doc a 2”");
  });

  it("does not say Moved when the server left the item where it was", async () => {
    const place = { workspaceType: "Lab", workspaceId: null, parentPageId: "cf" };
    fetchMock.mockImplementation(async (_url: string, init: { body: string }) => ({
      ok: true,
      clone() {
        return this;
      },
      json: async () => (JSON.parse(init.body).preview ? NO_CHANGE : { ok: true, moved: { from: place, to: place, workspaceChanged: false, renamedTo: null } }),
    }));
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]], "cf"));
    expect(calls.info).not.toHaveBeenCalled();
    expect(calls.error).toHaveBeenCalledWith("It's already there");
  });

  it("refuses to move into or out of a virtual space", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "shared", [lab.items[0]]));
    expect(calls.error).toHaveBeenCalledWith("Open the document to change where it lives");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a refused move with the server's reason", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "No access" }) });
    const { calls, result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]]));
    expect(calls.error).toHaveBeenCalledWith("No access");
  });

  const sentBody = (n = 0) => JSON.parse(moveCalls()[n][1].body);

  it("sends docs and files through the one move route, naming the drive for a top-level drop", async () => {
    const file = { ...doc("x"), type: "file" } as DriveItem;
    const { result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0], file]));
    expect(moveCalls().map(([url]) => url)).toEqual(["/api/drive/move", "/api/drive/move"]);
    expect(sentBody(0)).toEqual({
      itemType: "page",
      itemId: "a",
      destFolderPageId: null,
      destDrive: { workspaceType: "Core", workspaceId: null },
    });
    expect(sentBody(1)).toEqual({
      itemType: "file",
      itemId: "x",
      destFolderPageId: null,
      destDrive: { workspaceType: "Core", workspaceId: null },
    });
  });

  it("lands a drop on a folder in another drive in that folder, naming no drive", async () => {
    const { result } = setup();
    await act(async () => result.current.onMoveToScope("lab", "core", [lab.items[0]], "cf"));
    expect(sentBody()).toEqual({ itemType: "page", itemId: "a", destFolderPageId: "cf" });
  });

  it("lets a file move into a project drive", async () => {
    const project: DriveTreeScope = { id: "proj-1", label: "Bike Share", iconEmoji: null, items: [folder("pf")] };
    const file = { ...doc("x"), type: "file" } as DriveItem;
    const { result } = setup({ driveScopes: [lab, project] });
    await act(async () => result.current.onMoveToScope("lab", "proj-1", [file], "pf"));
    expect(sentBody()).toEqual({ itemType: "file", itemId: "x", destFolderPageId: "pf" });
    await act(async () => result.current.onMoveToScope("lab", "proj-1", [file]));
    expect(sentBody(1)).toMatchObject({ destFolderPageId: null, destDrive: { workspaceType: "Project", workspaceId: "proj-1" } });
  });

  it("offers a file the project drives as destinations too", async () => {
    const project: DriveTreeScope = { id: "proj-1", label: "Bike Share", iconEmoji: null, items: [] };
    const file = { ...doc("x"), type: "file" } as DriveItem;
    const { result } = setup({ driveScopes: [lab, project] });
    act(() => void result.current.requestMoveCrossDrive("lab", file));
    expect(result.current.movePicker?.drives.map((d) => d.id)).toEqual(["lab", "proj-1"]);
  });

  it("stars the items instead of moving them when they are dropped on Favorites", async () => {
    const favorites: DriveTreeScope = { id: "favorites", label: "Favorites", iconEmoji: null, items: [] };
    const { calls, result } = setup({ driveScopes: [lab, core, favorites] });
    await act(async () => result.current.onMoveToScope("lab", "favorites", [lab.items[0], lab.items[1]]));
    expect(calls.addFavorites).toHaveBeenCalledWith([lab.items[0], lab.items[1]]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls.confirm).not.toHaveBeenCalled();
  });
});

describe("useDriveHubMoves: destination picker", () => {
  it("opens the picker for a bulk move, then moves everything to the pick and reports once", async () => {
    const { calls, result } = setup();
    let done!: Promise<void>;
    act(() => {
      done = result.current.onBulkMove([lab.items[0], lab.items[1]]);
    });
    expect(result.current.movePicker?.heading).toBe("Move 2 items");
    expect(result.current.movePicker?.disabledDest).toEqual({ driveId: "lab", folderId: null });
    await act(async () => {
      result.current.resolveMovePicker({ driveId: "core", folderId: null });
      await done;
    });
    expect(result.current.movePicker).toBeNull();
    expect(moveCalls()).toHaveLength(2);
    expect(calls.info).toHaveBeenCalledTimes(1);
  });

  it("offers only destinations the viewer can add to", () => {
    const readOnlyFolder = { ...folder("ro"), can: { edit: false, organize: false, delete: false, share: false } } as DriveItem;
    const writable = { ...folder("rw"), can: { edit: true, organize: true, delete: true, share: true } } as DriveItem;
    const labScope: DriveTreeScope = { ...lab, items: [...lab.items, readOnlyFolder, writable] };
    const { result } = setup({ driveScopes: [labScope, core] });
    act(() => void result.current.requestMoveCrossDrive("lab", lab.items[0]));
    const ids = result.current.movePicker?.folders.map((f) => f.id);
    expect(ids).toContain("rw");
    expect(ids).not.toContain("ro");
  });

  it("moves nothing when the picker is cancelled", async () => {
    const { calls, result } = setup();
    let done!: Promise<void>;
    act(() => {
      done = result.current.requestMoveCrossDrive("lab", lab.items[0]);
    });
    expect(result.current.movePicker?.heading).toBe('Move "Doc a"');
    await act(async () => {
      result.current.resolveMovePicker(null);
      await done;
    });
    expect(result.current.movePicker).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(calls.confirm).not.toHaveBeenCalled();
  });

  it("bans a folder and its subtree as its own destination", () => {
    const { result } = setup();
    act(() => void result.current.requestMoveCrossDrive("lab", lab.items[3]));
    expect(result.current.movePicker?.disabledFolderIds?.has("f1")).toBe(true);
  });

  it("offers no drive that is virtual, and says when there is nowhere to go", async () => {
    const { calls, result } = setup({ driveScopes: [lab, shared] });
    act(() => void result.current.requestMoveCrossDrive("lab", lab.items[0]));
    expect(result.current.movePicker?.drives.map((d) => d.id)).toEqual(["lab"]);
    act(() => result.current.resolveMovePicker(null));
    const only = setup({ driveScopes: [shared] });
    await act(async () => only.result.current.requestMoveCrossDrive("shared", lab.items[0]));
    expect(only.calls.error).toHaveBeenCalledWith("There's nowhere else to move this");
    expect(only.result.current.movePicker).toBeNull();
    expect(calls.error).not.toHaveBeenCalled();
  });

  it("ignores a bulk move with no items, no open drive, or inside a virtual space", async () => {
    const { calls, result } = setup({ effectiveScopeId: null });
    await act(async () => result.current.onBulkMove([lab.items[0]]));
    await act(async () => result.current.onBulkMove([]));
    expect(result.current.movePicker).toBeNull();
    const virtual = setup({ effectiveScopeId: "shared" });
    await act(async () => virtual.result.current.onBulkMove([lab.items[0]]));
    expect(virtual.calls.error).toHaveBeenCalledWith("Open the document to change where it lives");
    expect(calls.error).not.toHaveBeenCalled();
  });
});

describe("useDriveHubMoves: moving within My Drive", () => {
  const editable = { edit: true, organize: true, delete: true, share: true };
  const mineFolder = { ...folder("mf"), can: editable } as DriveItem;
  const mineDoc = { ...doc("md"), can: editable } as DriveItem;
  const nested = { ...doc("nd", "mf"), can: editable } as DriveItem;
  const mine: DriveTreeScope = { id: "mine", label: "My Drive", iconEmoji: null, items: [mineFolder, mineDoc, nested] };

  it("offers My Drive and its folders for an item already in it", () => {
    const { result } = setup({ driveScopes: [lab, mine], effectiveScopeId: "mine" });
    act(() => void result.current.requestMoveCrossDrive("mine", mineDoc));
    expect(result.current.movePicker?.drives.map((d) => d.id)).toContain("mine");
    expect(result.current.movePicker?.folders.map((f) => f.id)).toContain("mf");
  });

  it("does not offer My Drive for an item from another drive", () => {
    const { result } = setup({ driveScopes: [lab, mine] });
    act(() => void result.current.requestMoveCrossDrive("lab", lab.items[0]));
    expect(result.current.movePicker?.drives.map((d) => d.id)).not.toContain("mine");
  });

  it("files a doc into a My Drive folder through the picker", async () => {
    const { result } = setup({ driveScopes: [lab, mine], effectiveScopeId: "mine" });
    let done!: Promise<void>;
    act(() => {
      done = result.current.requestMoveCrossDrive("mine", mineDoc);
    });
    await act(async () => {
      result.current.resolveMovePicker({ driveId: "mine", folderId: "mf" });
      await done;
    });
    expect(moveCalls()).toHaveLength(1);
    expect(JSON.parse(moveCalls()[0][1].body)).toEqual({ itemType: "page", itemId: "md", destFolderPageId: "mf" });
  });

  it("moves a doc back to the top of My Drive without naming a drive the move route refuses", async () => {
    const { result } = setup({ driveScopes: [lab, mine], effectiveScopeId: "mine" });
    let done!: Promise<void>;
    act(() => {
      done = result.current.requestMoveCrossDrive("mine", nested);
    });
    await act(async () => {
      result.current.resolveMovePicker({ driveId: "mine", folderId: null });
      await done;
    });
    expect(JSON.parse(moveCalls()[0][1].body)).toEqual({ itemType: "page", itemId: "nd", destFolderPageId: null });
    expect(JSON.parse(previewCalls()[0][1].body)).not.toHaveProperty("destDrive");
  });
});

describe("useDriveHubMoves: drives that are not loaded yet", () => {
  const unloaded: DriveTreeScope = { id: "education", label: "Education", iconEmoji: null, items: [], loaded: false };
  const loadedEducation: DriveTreeScope = { ...unloaded, items: [folder("course")], loaded: undefined };

  it("loads the destination drives before offering them in the picker", async () => {
    const ensureScopes = vi.fn(async () => new Map([["education", loadedEducation]]));
    const { result } = setup({ driveScopes: [lab, core, unloaded], ensureScopes });
    void result.current.requestMoveCrossDrive("lab", lab.items[0]);
    await act(async () => void (await Promise.resolve()));
    expect(ensureScopes).toHaveBeenCalledWith(["education"]);
    expect(result.current.movePicker?.drives.map((d) => d.id)).toContain("education");
  });

  it("does not load All projects just to offer it", async () => {
    const allProjects: DriveTreeScope = { id: "projects-all", label: "All projects", iconEmoji: null, items: [], loaded: false };
    const ensureScopes = vi.fn(async () => new Map());
    const { result } = setup({ driveScopes: [lab, core, allProjects], ensureScopes });
    void result.current.requestMoveCrossDrive("lab", lab.items[0]);
    await act(async () => void (await Promise.resolve()));
    expect(ensureScopes).not.toHaveBeenCalled();
  });

  it("offers places for an item in a drive that only just loaded", async () => {
    const inCourse = { ...lab.items[0], id: "late", parentFolderId: "course" } as DriveItem;
    const loaded = { ...loadedEducation, items: [folder("course"), inCourse] };
    const { result } = setup({ driveScopes: [lab, core, unloaded], getScopes: () => [lab, core, loaded] });
    await act(async () => void result.current.requestMoveCrossDrive("education", inCourse));
    expect(result.current.movePicker?.drives.map((d) => d.id)).toContain("lab");
  });

  it("moves into a drive that only just loaded, reading it as it is now", async () => {
    const { calls, result } = setup({ driveScopes: [lab, core, unloaded], getScopes: () => [lab, core, loadedEducation] });
    await act(async () => result.current.onMoveToScope("lab", "education", [lab.items[0]], "course"));
    expect(moveCalls()).toHaveLength(1);
    expect(calls.error).not.toHaveBeenCalled();
  });
});

describe("useDriveHubMoves: Copy to", () => {
  const copyCalls = () => fetchMock.mock.calls.filter(([url]) => url === "/api/drive/copy");
  const sent = () => JSON.parse(copyCalls()[0][1].body);
  const project: DriveTreeScope = { id: "proj-1", label: "Bike Share", iconEmoji: null, items: [{ ...folder("pf"), can: { edit: true, organize: true, delete: true, share: true } } as DriveItem] };

  async function pickAndCopy(item: DriveItem, dest: { driveId: string; folderId: string | null }, options: Partial<DriveHubMovesOptions> = {}) {
    const setupResult = setup({ driveScopes: [lab, core, project], ...options });
    let copied: Promise<void> | undefined;
    act(() => {
      copied = setupResult.result.current.requestCopy("lab", item);
    });
    expect(setupResult.result.current.movePicker).not.toBeNull();
    await act(async () => setupResult.result.current.resolveMovePicker(dest));
    await copied;
    return setupResult;
  }

  it("opens the picker in copy mode: a copy may go back where it came from, and into My Drive", async () => {
    const mine: DriveTreeScope = { id: "mine", label: "My Drive", iconEmoji: null, items: [] };
    const { result } = setup({ driveScopes: [lab, mine, project] });
    act(() => void result.current.requestCopy("lab", lab.items[0]));
    expect(result.current.movePicker!.heading).toBe("Copy “Doc a” to…");
    expect(result.current.movePicker!.drives.map((d) => d.id)).toContain("mine");
    expect(result.current.movePicker!.disabledDest).toBeNull();
  });

  it("copies a document to the picked folder, with no confirm, and says where, with Open", async () => {
    const onOpenDestination = vi.fn();
    const { calls } = await pickAndCopy(lab.items[0], { driveId: "proj-1", folderId: "pf" }, { onOpenDestination });
    expect(sent()).toEqual({ item: { type: "page", id: "a" }, target: { folderId: "pf" } });
    expect(calls.confirm).not.toHaveBeenCalled();
    const [message, opts] = calls.success.mock.calls[0];
    expect(message).toContain("Copied “Doc a” to");
    expect(message).toContain("Bike Share");
    await act(async () => opts.actions[0].onClick());
    expect(opts.actions[0].label).toBe("Open");
    expect(onOpenDestination).toHaveBeenCalledWith("proj-1", "pf");
    expect(calls.revalidate).toHaveBeenCalledWith(["proj-1"]);
  });

  it("sends files as files", async () => {
    await pickAndCopy({ ...doc("x"), type: "file" } as DriveItem, { driveId: "core", folderId: "cf" });
    expect(sent().item).toEqual({ type: "file", id: "x" });
  });

  it("counts what came along with a folder", async () => {
    fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => (url === "/api/drive/copy" ? { id: "n", pages: 4, files: 2 } : {}) }));
    const { calls } = await pickAndCopy(folder("f1"), { driveId: "core", folderId: "cf" });
    expect(calls.success.mock.calls[0][0]).toContain("and 5 items inside");
  });

  it("reports the server's reason when a copy is refused, and does not say Copied", async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({ error: "You can't put things in that folder" }) }));
    const { calls } = await pickAndCopy(lab.items[0], { driveId: "core", folderId: "cf" });
    expect(calls.error).toHaveBeenCalledWith("You can't put things in that folder");
    expect(calls.success).not.toHaveBeenCalled();
  });

  it("does nothing when the picker is cancelled", async () => {
    const { result, calls } = setup();
    let copied: Promise<void> | undefined;
    act(() => {
      copied = result.current.requestCopy("lab", lab.items[0]);
    });
    await act(async () => result.current.resolveMovePicker(null));
    await copied;
    expect(copyCalls()).toHaveLength(0);
    expect(calls.success).not.toHaveBeenCalled();
  });
});
