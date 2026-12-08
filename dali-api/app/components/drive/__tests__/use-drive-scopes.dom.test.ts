// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { fetchDriveScopes, refreshTargets, useDriveScopes } from "~/components/drive/use-drive-scopes";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";
import { renderHook } from "./render-hook";

const doc = (id: string, over: Record<string, unknown> = {}) =>
  ({ type: "doc", id, title: id, parentFolderId: null, iconEmoji: null, updatedAt: "2026-01-01T00:00:00.000Z", href: `/documents/${id}`, ...over }) as unknown as DriveItem;
const bare = (id: string): DriveTreeScope => ({ id, label: id, iconEmoji: null, items: [], loaded: false });
const full = (id: string, items: DriveItem[]): DriveTreeScope => ({ id, label: id, iconEmoji: null, items });

const LIST = [bare("mine"), bare("favorites"), full("lab", [doc("lab-doc")]), bare("projects"), bare("education")];

const server: Record<string, DriveItem[]> = {};
const fetchMock = vi.fn();
const requested = () => fetchMock.mock.calls.map(([url]) => new URL(url, "http://x").searchParams.get("scope"));

beforeEach(() => {
  fetchMock.mockReset();
  for (const k of Object.keys(server)) delete server[k];
  Object.assign(server, { mine: [doc("mine-doc")], favorites: [doc("fav")], projects: [doc("proj-doc")], education: [doc("edu-doc")], lab: [doc("lab-doc")] });
  fetchMock.mockImplementation(async (url: string) => {
    const ids = (new URL(url, "http://x").searchParams.get("scope") ?? "").split(",");
    return {
      ok: true,
      json: async () => ({
        scopes: ids.map((id) => ({ id, label: id, iconEmoji: null, items: server[id] })),
        itemTagIds: Object.fromEntries(ids.flatMap((id) => server[id].map((i) => [i.id, [`tag-${id}`]]))),
      }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
});
const mounted: Array<() => void> = [];
afterEach(() => {
  vi.unstubAllGlobals();
  mounted.splice(0).forEach((u) => u());
});

function setup(over: { scopes?: DriveTreeScope[]; term?: string | null; onError?: (ids: string[]) => void } = {}) {
  const props = { loaderScopes: over.scopes ?? LIST, loaderTags: { "lab-doc": ["tag-lab"] }, term: over.term ?? null, onError: over.onError };
  const hook = renderHook(useDriveScopes, { initialProps: props });
  mounted.push(hook.unmount);
  return { ...hook, props };
}
const idsOf = (scopes: DriveTreeScope[], id: string) => scopes.find((s) => s.id === id)?.items.map((i) => i.id);

describe("refreshTargets", () => {
  const scopes = [bare("mine"), full("favorites", []), full("lab", []), full("core", []), full("shared", [])];
  it("is the loaded drives named, plus the listings that hold copies of items", () => {
    expect(refreshTargets(scopes, ["lab"])).toEqual(["favorites", "lab", "shared"]);
  });
  it("never includes a drive that is not loaded", () => {
    expect(refreshTargets(scopes, ["mine"])).toEqual(["favorites", "shared"]);
  });
  it("is every loaded drive when none is named", () => {
    expect(refreshTargets(scopes)).toEqual(["favorites", "lab", "core", "shared"]);
  });
});

describe("fetchDriveScopes", () => {
  it("asks for the drives, carrying the term, and turns dates back into dates", async () => {
    const out = await fetchDriveScopes(["lab", "projects"], "t1");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/drive/scope?scope=lab%2Cprojects&term=t1");
    expect(out.scopes[0].items[0].updatedAt).toBeInstanceOf(Date);
  });
  it("throws when the server refuses", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    await expect(fetchDriveScopes(["core"], null)).rejects.toThrow("404");
  });
});

describe("useDriveScopes: loading on demand", () => {
  it("shows the loader's drives as they came, fetching nothing", () => {
    const { result } = setup();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.scopes.map((s) => [s.id, s.loaded])).toEqual([["mine", false], ["favorites", false], ["lab", undefined], ["projects", false], ["education", false]]);
  });

  it("fetches a drive the first time it is asked for and fills it, with its tags", async () => {
    const { result } = setup();
    await act(async () => void (await result.current.ensure(["projects"])));
    expect(requested()).toEqual(["projects"]);
    expect(idsOf(result.current.scopes, "projects")).toEqual(["proj-doc"]);
    expect(result.current.scopes.find((s) => s.id === "projects")!.loaded).toBeUndefined();
    expect(result.current.itemTagIds).toEqual({ "lab-doc": ["tag-lab"], "proj-doc": ["tag-projects"] });
  });

  it("caches a drive by id: asking again, or for one the loader filled, fetches nothing", async () => {
    const { result } = setup();
    await act(async () => void (await result.current.ensure(["projects"])));
    await act(async () => void (await result.current.ensure(["projects", "lab"])));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fetches several drives in one request and shares one request between callers", async () => {
    const { result } = setup();
    await act(async () => {
      await Promise.all([result.current.ensure(["mine", "education"]), result.current.ensure(["mine"])]);
    });
    expect(requested()).toEqual(["mine,education"]);
    expect(idsOf(result.current.scopes, "education")).toEqual(["edu-doc"]);
  });

  it("resolves with the drives filled, for a flow that waits on them", async () => {
    const { result } = setup();
    let filled!: Map<string, DriveTreeScope>;
    await act(async () => void (filled = await result.current.ensure(["education"])));
    expect(filled.get("education")!.items.map((i) => i.id)).toEqual(["edu-doc"]);
  });

  it("carries the selected term on every fetch", async () => {
    const { result } = setup({ term: "t1" });
    await act(async () => void (await result.current.ensure(["mine"])));
    expect(fetchMock.mock.calls[0][0]).toContain("term=t1");
  });

  it("says when a drive could not load, and does not keep retrying it", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    const onError = vi.fn();
    const { result } = setup({ onError });
    await act(async () => void (await result.current.ensure(["mine"])));
    expect(onError).toHaveBeenCalledWith(["mine"]);
    expect(result.current.hasFailed("mine")).toBe(true);
    expect(result.current.scopes.find((s) => s.id === "mine")!.loaded).toBe(false);
  });

  it("starts over when the loader hands back new data", async () => {
    const { result, rerender, props } = setup();
    await act(async () => void (await result.current.ensure(["projects"])));
    rerender({ ...props, loaderScopes: [...LIST] });
    expect(result.current.scopes.find((s) => s.id === "projects")!.loaded).toBe(false);
    expect(result.current.itemTagIds).toEqual({ "lab-doc": ["tag-lab"] });
  });

  it("reports loading while a request is out", async () => {
    let finish!: () => void;
    fetchMock.mockImplementation(
      () => new Promise((resolve) => (finish = () => resolve({ ok: true, json: async () => ({ scopes: [full("mine", [])], itemTagIds: {} }) }))),
    );
    const { result } = setup();
    let pending!: Promise<unknown>;
    await act(async () => void (pending = result.current.ensure(["mine"])));
    expect(result.current.loading).toBe(true);
    await act(async () => {
      finish();
      await pending;
    });
    expect(result.current.loading).toBe(false);
  });
});

describe("useDriveScopes: refreshing only what a write touched", () => {
  async function opened() {
    const h = setup();
    await act(async () => void (await h.result.current.ensure(["projects", "education"])));
    fetchMock.mockClear();
    return h;
  }

  it("refetches only the drive that changed, not the rest of the hub", async () => {
    const { result } = await opened();
    server.projects = [doc("proj-doc"), doc("new-doc")];
    await act(async () => void (await result.current.refresh(["projects"])));
    expect(requested()).toEqual(["projects"]);
    expect(idsOf(result.current.scopes, "projects")).toEqual(["proj-doc", "new-doc"]);
    expect(idsOf(result.current.scopes, "education")).toEqual(["edu-doc"]);
  });

  it("refetches the source and the destination of a move, and nothing else", async () => {
    const { result } = await opened();
    await act(async () => void (await result.current.refresh(["projects", "education"])));
    expect(requested()).toEqual(["projects,education"]);
  });

  it("refetches the Lab when the loader filled it, and also Favorites once it is loaded", async () => {
    const { result } = setup();
    await act(async () => void (await result.current.ensure(["favorites"])));
    fetchMock.mockClear();
    await act(async () => void (await result.current.refresh(["lab"])));
    expect(requested()).toEqual(["favorites,lab"]);
  });

  it("skips a drive that was never loaded: it will load fresh when opened", async () => {
    const { result } = setup();
    await act(async () => void (await result.current.refresh(["mine"])));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refetches every loaded drive when none is named", async () => {
    const { result } = await opened();
    await act(async () => void (await result.current.refresh()));
    expect(requested()).toEqual(["lab,projects,education"]);
  });

  it("keeps the newest answer when two refreshes overlap", async () => {
    const { result } = await opened();
    const answers: Array<(items: DriveItem[]) => void> = [];
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) =>
          answers.push((items) => resolve({ ok: true, json: async () => ({ scopes: [full("projects", items)], itemTagIds: {} }) })),
        ),
    );
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    await act(async () => {
      first = result.current.refresh(["projects"]);
      second = result.current.refresh(["projects"]);
    });
    await act(async () => {
      answers[1]([doc("newest")]);
      await second;
      answers[0]([doc("stale")]);
      await first;
    });
    expect(idsOf(result.current.scopes, "projects")).toEqual(["newest"]);
  });
});

describe("useDriveScopes: favorites on the page", () => {
  it("stars an item wherever it is listed at once, before the server answers", async () => {
    const h = setup({ scopes: [full("lab", [doc("a"), doc("b")]), full("favorites", [doc("a")])] });
    act(() => h.result.current.patchItem("a", { favorited: true } as never));
    for (const id of ["lab", "favorites"]) {
      expect(h.result.current.scopes.find((s) => s.id === id)!.items.find((i) => i.id === "a")).toMatchObject({ favorited: true });
    }
    expect(h.result.current.scopes[0].items.find((i) => i.id === "b")).not.toHaveProperty("favorited");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("puts it back when the change is rolled back", async () => {
    const h = setup({ scopes: [full("lab", [doc("a", { favorited: false })])] });
    act(() => h.result.current.patchItem("a", { favorited: true } as never));
    act(() => h.result.current.patchItem("a", { favorited: false } as never));
    expect(h.result.current.scopes[0].items[0]).toMatchObject({ favorited: false });
  });

  it("leaves an unloaded drive alone", () => {
    const h = setup();
    act(() => h.result.current.patchItem("mine-doc", { favorited: true } as never));
    expect(h.result.current.scopes.find((s) => s.id === "mine")!.items).toEqual([]);
  });

  it("keeps a patch through a refresh that has not come back yet, then takes the server's answer", async () => {
    const h = setup();
    act(() => h.result.current.patchItem("lab-doc", { favorited: true } as never));
    server.lab = [doc("lab-doc", { favorited: true })];
    await act(async () => void (await h.result.current.refresh(["lab"])));
    expect(h.result.current.scopes.find((s) => s.id === "lab")!.items[0]).toMatchObject({ favorited: true });
  });
});
