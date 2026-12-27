// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const answer = vi.hoisted(() => ({ data: undefined as { ok: boolean } | undefined, toastError: vi.fn() }));
vi.mock("react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  useFetcher: () => ({ submit: vi.fn(), state: "idle", data: answer.data }),
}));
vi.mock("~/components/ReactionBar", () => ({
  ReactionPicker: ({ onReact }: { onReact: (emoji: string) => void }) => <button onClick={() => onReact("❤️")}>react</button>,
  ReactionEmoji: ({ emoji }: { emoji: string }) => <span>{emoji}</span>,
}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: answer.toastError }) }));
vi.mock("~/community/components/GalleryPostMenu", () => ({
  GalleryPostMenu: ({ similar }: { similar?: boolean }) => <i data-menu-similar={String(Boolean(similar))} />,
}));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));

import { GalleryMasonry } from "../GalleryMasonry";
import type { GalleryTileData } from "~/community/lib/gallery.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let resize: (width: number) => void = () => {};
class FakeResizeObserver {
  constructor(private cb: ResizeObserverCallback) {}
  observe() {
    resize = (width) =>
      this.cb([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  disconnect() {}
  unobserve() {}
}

const post = (id: string) =>
  ({
    kind: "post",
    id,
    imageUrl: `/img/${id}`,
    displayUrl: null,
    width: 800,
    height: 800,
    color: "#000000",
    caption: null,
    hidden: false,
    createdAt: "2026-10-23T00:00:00.000Z",
    takenAt: null,
    feedAt: "2026-10-23T00:00:00.000Z",
    albumId: null,
    albumTitle: null,
    author: { id: "u1", name: "Maya Chen", classYear: 2026, photoUrl: null },
    reactions: [],
    commentCount: 0,
    mine: false,
    canModerate: false,
    canRemoveFromAlbum: false,
  }) as GalleryTileData;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const loading = () =>
  Object.fromEntries(
    [...container.querySelectorAll("img")].map((img) => [
      img.getAttribute("src"),
      [img.getAttribute("loading"), img.getAttribute("fetchpriority")],
    ]),
  );

describe("GalleryMasonry image loading", () => {
  it("fetches the first row at once and leaves the rest to lazy loading", () => {
    const posts = ["a", "b", "c", "d", "e", "f", "g"].map(post);
    act(() => root.render(<GalleryMasonry posts={posts} />));
    act(() => resize(720));

    expect(loading()).toEqual({
      "/img/a": ["eager", "high"],
      "/img/b": ["eager", "high"],
      "/img/c": ["eager", "high"],
      "/img/d": ["lazy", "auto"],
      "/img/e": ["lazy", "auto"],
      "/img/f": ["lazy", "auto"],
      "/img/g": ["lazy", "auto"],
    });
  });

  it("links each tile's comment button to its post", () => {
    act(() => root.render(<GalleryMasonry posts={[post("a")]} />));
    const comment = container.querySelector('a[aria-label="Comment"]');
    expect(comment?.getAttribute("href")).toBe("/community/gallery/a");
  });

  it("follows the column count as the feed resizes", () => {
    const posts = ["a", "b", "c", "d"].map(post);
    act(() => root.render(<GalleryMasonry posts={posts} />));
    act(() => resize(480));

    expect(loading()).toEqual({
      "/img/a": ["eager", "high"],
      "/img/b": ["eager", "high"],
      "/img/c": ["lazy", "auto"],
      "/img/d": ["lazy", "auto"],
    });
  });
});

describe("GalleryMasonry tile menu", () => {
  it("offers More like this on every photo tile", () => {
    act(() => root.render(<GalleryMasonry posts={[post("a"), post("b")]} />));
    const menus = [...container.querySelectorAll("[data-menu-similar]")];
    expect(menus).toHaveLength(2);
    expect(menus.every((m) => m.getAttribute("data-menu-similar") === "true")).toBe(true);
  });
});

describe("GalleryMasonry reactions", () => {
  it("takes a refused reaction back and says so", () => {
    const tile = post("a");
    act(() => root.render(<GalleryMasonry posts={[tile]} />));
    act(() => [...container.querySelectorAll("button")].find((b) => b.textContent === "react")!.click());
    expect(container.textContent).toContain("❤️ 1");
    answer.data = { ok: false };
    act(() => root.render(<GalleryMasonry posts={[tile]} />));
    expect(container.textContent).not.toContain("❤️ 1");
    expect(answer.toastError).toHaveBeenCalledWith("Couldn't do that. Try again.");
    answer.data = undefined;
  });
});
