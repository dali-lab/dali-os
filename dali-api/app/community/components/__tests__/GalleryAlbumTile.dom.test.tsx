// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  useFetcher: () => ({ submit: vi.fn(), state: "idle" }),
}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock("~/components/ReactionBar", () => ({ ReactionPicker: () => null }));
vi.mock("~/community/components/GalleryPostMenu", () => ({ GalleryPostMenu: () => null }));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));

import { GalleryMasonry } from "../GalleryMasonry";
import type { FeedTile } from "~/community/lib/gallery.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeResizeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;

const album = {
  kind: "album",
  id: "p9",
  albumId: "a1",
  title: "Technigala 26F",
  count: 117,
  feedAt: "2026-11-17T00:00:00.000Z",
  createdAt: "2026-11-17T00:00:00.000Z",
  imageUrl: "/img/cover",
  width: 800,
  height: 600,
  color: "#000000",
  contributorCount: 1,
  contributors: [{ id: "u1", name: "Sean Hughes" }],
} as FeedTile;

const post = (over: Record<string, unknown> = {}) =>
  ({
    kind: "post",
    id: "p1",
    imageUrl: "/img/p1",
    width: 800,
    height: 800,
    color: "#000000",
    caption: "Table 12",
    hidden: false,
    albumId: null,
    albumTitle: null,
    author: { id: "u1", name: "Ada", classYear: 2027, photoUrl: null },
    reactions: [],
    commentCount: 0,
    mine: false,
    canModerate: false,
    ...over,
  }) as unknown as FeedTile;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("album tile in the feed", () => {
  it("shows the count and links to the album page", () => {
    act(() => root.render(<GalleryMasonry posts={[album]} />));
    expect(container.textContent).toContain("117 photos");
    expect(container.textContent).toContain("Technigala 26F");
    expect(container.textContent).toContain("Sean Hughes");
    const links = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links.every((h) => h === "/community/gallery?album=a1")).toBe(true);
    expect(container.querySelector("a")!.getAttribute("aria-label")).toBe("Technigala 26F, 117 photos");
  });

  it("lays out albums and posts together", () => {
    act(() => root.render(<GalleryMasonry posts={[album, post()]} />));
    expect(container.querySelectorAll("article")).toHaveLength(2);
  });

  it("names the album on a small album's post, and not on the album's own page", () => {
    const inAlbum = post({ albumId: "a2", albumTitle: "Kickoff" });
    act(() => root.render(<GalleryMasonry posts={[inAlbum]} />));
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Kickoff");
    expect(link?.getAttribute("href")).toBe("/community/gallery?album=a2");

    act(() => root.render(<GalleryMasonry posts={[inAlbum]} hideAlbum />));
    expect(container.textContent).not.toContain("Kickoff");
  });
});
