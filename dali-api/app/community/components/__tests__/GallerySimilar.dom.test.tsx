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
}));

import { GallerySimilarStrip } from "../GallerySimilarStrip";
import { NoSearchMatches, SearchCount } from "../GallerySearchResults";
import type { GalleryTileData, SimilarStrip } from "~/community/lib/gallery.server";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const post = (id: string) =>
  ({
    id,
    imageUrl: `/img/${id}`,
    width: 4,
    height: 3,
    color: "#000000",
    caption: `Caption ${id}`,
    author: { id: "u1", name: "Maya Chen" },
  }) as GalleryTileData;

describe("GallerySimilarStrip", () => {
  it("titles an album strip, counts its photos, links each photo and ends with Open album", () => {
    const strip: SimilarStrip = {
      kind: "album",
      albumId: "gala",
      title: "Technigala 26F",
      count: 117,
      date: "2026-11-17T17:00:00.000Z",
      posts: [post("a"), post("b")],
    };
    act(() => root.render(<GallerySimilarStrip strip={strip} />));
    expect(container.querySelector("h2")?.textContent).toBe("More from Technigala 26F117 photos · Nov 17");
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/community/gallery/a", "/community/gallery/b", "/community/gallery?album=gala"]);
    expect(container.textContent).toContain("Open album");
  });

  it("titles an upload-set strip More from this set, with no album link", () => {
    act(() => root.render(<GallerySimilarStrip strip={{ kind: "batch", posts: [post("a")] }} />));
    expect(container.querySelector("h2")?.textContent).toBe("More from this set");
    expect(container.textContent).not.toContain("Open album");
    expect(container.querySelectorAll("a")).toHaveLength(1);
  });
});

describe("search results copy", () => {
  it("counts the photos found", () => {
    act(() => root.render(<SearchCount total={38} />));
    expect(container.textContent).toBe("38 photos");
    act(() => root.render(<SearchCount total={1} />));
    expect(container.textContent).toBe("1 photo");
  });

  it("says no photos match and what search looks at", () => {
    act(() => root.render(<NoSearchMatches q="giraffe" contentSearch />));
    expect(container.textContent).toContain('No photos match "giraffe"');
    expect(container.textContent).toContain("Search looks at captions, names and what's in each photo.");
    expect(container.querySelector("[data-no-results]")).not.toBeNull();
  });

  it("doesn't promise photo content when that search is off", () => {
    act(() => root.render(<NoSearchMatches q="giraffe" contentSearch={false} />));
    expect(container.textContent).not.toContain("in each photo");
  });
});
