// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const state = vi.hoisted(() => ({ fetchers: [] as { state?: string; data?: { ok: boolean }; formData?: FormData }[] }));
vi.mock("react-router", () => ({ useFetchers: () => state.fetchers }));

import { useGonePosts } from "../useGonePosts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const form = (fields: Record<string, string>, state = "loading", ok = true) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return { formData: f, state, data: { ok } };
};

let gone: ReadonlySet<string> = new Set();
function Probe({ core }: { core: boolean }) {
  gone = useGonePosts(core);
  return null;
}

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  state.fetchers = [];
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

const render = (core = false) => act(() => root.render(<Probe core={core} />));

describe("useGonePosts", () => {
  it("drops a post once it is deleted or a member reports it, and keeps it dropped after the request ends", () => {
    render();
    state.fetchers = [form({ intent: "delete", postId: "p1" }), form({ intent: "report", postId: "p2" })];
    render();
    render();
    expect([...gone].sort()).toEqual(["p1", "p2"]);
    state.fetchers = [];
    render();
    expect([...gone].sort()).toEqual(["p1", "p2"]);
  });

  it("keeps a post whose delete or report was refused, or hasn't been answered yet", () => {
    state.fetchers = [
      form({ intent: "report", postId: "p1" }, "loading", false),
      form({ intent: "delete", postId: "p2" }, "loading", false),
      form({ intent: "report", postId: "p3" }, "submitting"),
    ];
    render();
    render();
    expect(gone.size).toBe(0);
  });

  it("keeps a post Core reported, since Core still sees it", () => {
    state.fetchers = [form({ intent: "report", postId: "p2" })];
    render(true);
    render(true);
    expect(gone.size).toBe(0);
  });

  it("ignores other writes", () => {
    state.fetchers = [form({ intent: "react", postId: "p3" }), form({ intent: "hide", postId: "p4" }), {}];
    render();
    render();
    expect(gone.size).toBe(0);
  });
});
