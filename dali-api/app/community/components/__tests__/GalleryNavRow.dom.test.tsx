// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const navigate = vi.fn();
vi.mock("react-router", () => ({
  useNavigate: () => navigate,
  useLocation: () => ({ pathname: "/community/gallery", search: "" }),
  Link: ({ to, prefetch: _p, preventScrollReset: _s, ...rest }: { to: string; prefetch?: string; preventScrollReset?: boolean }) => <a href={to} {...rest} />,
}));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));
const search = vi.hoisted(() => vi.fn((_props: { filters: unknown }) => null));
vi.mock("../GallerySearch", () => ({ GallerySearch: search }));
vi.mock("../GalleryFilterMenu", () => ({
  useGalleryFilterColumns: () => [{ key: "by", label: "Person", count: 1, summary: "Ada", onClear: () => {}, renderPicker: () => null }],
}));

import { GalleryNavRow, GalleryPostButton } from "../GalleryNavRow";
import type { GalleryPerson } from "~/community/lib/gallery.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ada = { id: "u1", name: "Ada", classYear: 2026, photoUrl: null, postCount: 3 } as GalleryPerson;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  navigate.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );

describe("GalleryNavRow", () => {
  it("opens the composer from the shared Post button", () => {
    const onPost = vi.fn();
    act(() => root.render(<GalleryNavRow onPost={onPost} />));

    const post = button("Post")!;
    expect(post.className).toContain("dali-btn--primary");
    act(() => post.click());
    expect(onPost).toHaveBeenCalledOnce();
  });

  it("Clear drops the filters and keeps the search", () => {
    act(() =>
      root.render(<GalleryNavRow person={ada} term="24S" results={{ q: "lab", people: [], posts: [] }} onPost={() => {}} />),
    );
    act(() => button("Clear")!.click());
    expect(navigate).toHaveBeenLastCalledWith("/community/gallery?q=lab");
  });

  it("hands search the person and term to keep", () => {
    act(() => root.render(<GalleryNavRow person={ada} term="24S" onPost={() => {}} />));
    expect(search.mock.lastCall![0].filters).toEqual({ by: "u1", term: "24S" });
  });
});

describe("GalleryNavRow tabs", () => {
  const tabs = () => [...container.querySelectorAll<HTMLAnchorElement>("nav a")];

  it("links Posts, keeping the search, and Albums", () => {
    act(() => root.render(<GalleryNavRow results={{ q: "lab", people: [], posts: [] }} onPost={() => {}} />));
    expect(tabs().map((t) => [t.textContent, t.getAttribute("href")])).toEqual([
      ["Posts", "/community/gallery?q=lab"],
      ["Albums", "/community/gallery?view=albums"],
    ]);
    expect(tabs()[0].getAttribute("aria-current")).toBe("page");
  });

  it("marks Albums on the grid and on an album page", () => {
    act(() => root.render(<GalleryNavRow albums postLabel="Add photos" onPost={() => {}} />));
    expect(tabs().map((t) => t.getAttribute("aria-current"))).toEqual([null, "page"]);
    expect(button("Add photos")).toBeDefined();
  });
});

describe("GalleryPostButton", () => {
  it("takes a custom label for empty states", () => {
    const onClick = vi.fn();
    act(() => root.render(<GalleryPostButton onClick={onClick} label="Post the first one" />));
    act(() => button("Post the first one")!.click());
    expect(onClick).toHaveBeenCalledOnce();
  });
});
