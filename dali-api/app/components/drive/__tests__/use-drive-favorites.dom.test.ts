// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";

vi.mock("~/components/favorites-live", () => ({ setPageFavorite: vi.fn() }));

import { setPageFavorite } from "~/components/favorites-live";
import { useDriveFavorites } from "~/components/drive/use-drive-favorites";
import type { DriveItem } from "~/drive/lib/drive.server";
import { renderHook } from "./render-hook";

const item = (id: string, over: Record<string, unknown> = {}) =>
  ({ type: "doc", id, title: id, parentFolderId: null, iconEmoji: null, updatedAt: new Date(0), href: `/documents/${id}`, ...over }) as unknown as DriveItem;

const mounted: Array<() => void> = [];
afterEach(() => mounted.splice(0).forEach((u) => u()));

function setup() {
  const calls = { patchItem: vi.fn(), refresh: vi.fn(), toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } };
  const hook = renderHook(useDriveFavorites, { initialProps: { patchItem: calls.patchItem, refresh: calls.refresh, toast: calls.toast as never } });
  mounted.push(hook.unmount);
  return { calls, result: hook.result };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(setPageFavorite).mockResolvedValue(true);
});

describe("favorite toggle", () => {
  it("shows the star before the server answers, then refreshes only Favorites", async () => {
    let answer!: (ok: boolean) => void;
    vi.mocked(setPageFavorite).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { calls, result } = setup();
    let pending!: Promise<void>;
    act(() => void (pending = result.current.toggle(item("a"))));
    expect(calls.patchItem).toHaveBeenCalledWith("a", { favorited: true });
    expect(calls.refresh).not.toHaveBeenCalled();
    await act(async () => {
      answer(true);
      await pending;
    });
    expect(calls.refresh).toHaveBeenCalledWith(["favorites"]);
    expect(calls.toast.error).not.toHaveBeenCalled();
  });

  it("unstars an item that is starred", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.toggle(item("a", { favorited: true })));
    expect(calls.patchItem).toHaveBeenCalledWith("a", { favorited: false });
    expect(setPageFavorite).toHaveBeenCalledWith("a", false);
  });

  it("rolls the star back and says so when the server refuses", async () => {
    vi.mocked(setPageFavorite).mockResolvedValue(false);
    const { calls, result } = setup();
    await act(async () => result.current.toggle(item("a")));
    expect(calls.patchItem.mock.calls).toEqual([["a", { favorited: true }], ["a", { favorited: false }]]);
    expect(calls.toast.error).toHaveBeenCalledWith("Couldn't update favorites");
    expect(calls.refresh).not.toHaveBeenCalled();
  });

  it("ignores items that cannot be favorites", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.toggle(item("f", { type: "file" })));
    expect(calls.patchItem).not.toHaveBeenCalled();
    expect(setPageFavorite).not.toHaveBeenCalled();
  });
});

describe("adding several favorites", () => {
  it("stars what is not starred, once each, and refreshes Favorites", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.addAll([item("a"), item("b", { favorited: true }), item("c")]));
    expect(vi.mocked(setPageFavorite).mock.calls).toEqual([["a", true], ["c", true]]);
    expect(calls.toast.success).toHaveBeenCalledWith("Added 2 items to Favorites");
    expect(calls.refresh).toHaveBeenCalledWith(["favorites"]);
  });

  it("rolls back only the ones that failed", async () => {
    vi.mocked(setPageFavorite).mockImplementation(async (id) => id !== "c");
    const { calls, result } = setup();
    await act(async () => result.current.addAll([item("a"), item("c")]));
    expect(calls.patchItem).toHaveBeenCalledWith("c", { favorited: false });
    expect(calls.patchItem).not.toHaveBeenCalledWith("a", { favorited: false });
    expect(calls.toast.error).toHaveBeenCalledWith("Couldn't add everything to Favorites");
    expect(calls.toast.success).toHaveBeenCalledWith("Added to Favorites");
  });

  it("says so, asking nothing, when everything is already starred", async () => {
    const { calls, result } = setup();
    await act(async () => result.current.addAll([item("a", { favorited: true })]));
    expect(calls.toast.info).toHaveBeenCalledWith("Already in Favorites");
    expect(setPageFavorite).not.toHaveBeenCalled();
  });
});
