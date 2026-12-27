// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { CONTENT_SEARCH_DEBOUNCE_MS, useContentSearch } from "~/components/drive/use-content-search";
import { renderHook } from "./render-hook";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ hits: [{ id: "d1", snippet: "…handbook…" }] }) });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(CONTENT_SEARCH_DEBOUNCE_MS + 10)));

describe("useContentSearch", () => {
  it("waits for typing to pause, then fetches once", async () => {
    const h = renderHook(useContentSearch, { initialProps: "han" });
    h.rerender("hand");
    h.rerender("handbook");
    expect(fetchMock).not.toHaveBeenCalled();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/drive/search?q=handbook");
    expect(h.result.current).toEqual([{ id: "d1", snippet: "…handbook…" }]);
    h.unmount();
  });

  it("adds title matches from any drive after the body matches, each naming its drive", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        hits: [{ id: "d1", snippet: "…handbook…", scopeId: "lab" }],
        titles: [{ id: "t1", scopeId: "projects-all" }],
      }),
    });
    const h = renderHook(useContentSearch, { initialProps: "handbook" });
    await settle();
    expect(h.result.current).toEqual([
      { id: "d1", snippet: "…handbook…", scopeId: "lab" },
      { id: "t1", snippet: "", scopeId: "projects-all" },
    ]);
    h.unmount();
  });

  it("carries the selected term so the drives line up with the ones on screen", async () => {
    window.history.replaceState({}, "", "/drive?term=t1");
    const h = renderHook(useContentSearch, { initialProps: "handbook" });
    await settle();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/drive/search?q=handbook&term=t1");
    window.history.replaceState({}, "", "/");
    h.unmount();
  });

  it("does not fetch for a short query", async () => {
    const h = renderHook(useContentSearch, { initialProps: "h" });
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(h.result.current).toEqual([]);
    h.unmount();
  });

  it("drops results that belong to an earlier query", async () => {
    const h = renderHook(useContentSearch, { initialProps: "handbook" });
    await settle();
    h.rerender("budget");
    expect(h.result.current).toEqual([]);
    h.unmount();
  });

  it("shows nothing when the request fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    const h = renderHook(useContentSearch, { initialProps: "handbook" });
    await settle();
    expect(h.result.current).toEqual([]);
    h.unmount();
  });
});
