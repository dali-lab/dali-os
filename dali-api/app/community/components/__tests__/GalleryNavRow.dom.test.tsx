// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const navigate = vi.fn();
vi.mock("react-router", () => ({ useNavigate: () => navigate }));
vi.mock("~/components/ui/Avatar", () => ({ Avatar: () => null }));
const search = vi.hoisted(() => vi.fn((_props: { filters: unknown }) => null));
vi.mock("../GallerySearch", () => ({ GallerySearch: search }));
vi.mock("../GalleryFilterMenu", () => ({ GalleryFilterMenu: () => null }));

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

  it("shows no person chip on the unfiltered feed", () => {
    act(() => root.render(<GalleryNavRow onPost={() => {}} />));
    expect(button("Stop showing only Ada's posts")).toBeUndefined();
  });

  it("clears a person filter back to the feed, keeping the search", () => {
    act(() =>
      root.render(
        <GalleryNavRow
          person={ada}
          results={{ q: "lab", people: [], posts: [] }}
          onPost={() => {}}
        />,
      ),
    );

    expect(container.textContent).toContain("Ada");
    act(() => button("Stop showing only Ada's posts")!.click());
    expect(navigate).toHaveBeenCalledWith("/community/gallery?q=lab");
  });

  it("has no Mine segment", () => {
    act(() => root.render(<GalleryNavRow onPost={() => {}} />));
    const radios = [...container.querySelectorAll("[role=radio]")].map((r) => r.textContent);
    expect(radios).toEqual(["All", "Albums"]);
  });

  it("labels your own person pill You", () => {
    act(() => root.render(<GalleryNavRow person={ada} userId="u1" onPost={() => {}} />));
    expect(container.textContent).toContain("You");
    expect(container.textContent).not.toContain("Ada");
    expect(button("Stop showing only your posts")).toBeDefined();
  });

  it("shows a term pill that clears back to the person and search", () => {
    act(() =>
      root.render(
        <GalleryNavRow person={ada} term="24S" results={{ q: "lab", people: [], posts: [] }} onPost={() => {}} />,
      ),
    );
    expect(container.textContent).toContain("24S");
    act(() => button("Stop showing only 24S")!.click());
    expect(navigate).toHaveBeenLastCalledWith("/community/gallery?by=u1&q=lab");
  });

  it("keeps the term when the person pill is cleared", () => {
    act(() => root.render(<GalleryNavRow person={ada} term="24S" onPost={() => {}} />));
    act(() => button("Stop showing only Ada's posts")!.click());
    expect(navigate).toHaveBeenLastCalledWith("/community/gallery?term=24S");
  });

  it("hands search the person and term to keep", () => {
    act(() => root.render(<GalleryNavRow person={ada} term="24S" onPost={() => {}} />));
    expect(search.mock.lastCall![0].filters).toEqual({ by: "u1", term: "24S" });
  });
});

describe("GalleryNavRow albums", () => {
  it("goes to the albums grid from the Albums segment", () => {
    act(() => root.render(<GalleryNavRow onPost={() => {}} />));
    act(() => button("Albums")!.click());
    expect(navigate).toHaveBeenLastCalledWith("/community/gallery?view=albums");
  });

  it("marks Albums active on the grid and on an album page, and goes back to All from there", () => {
    act(() => root.render(<GalleryNavRow albums postLabel="Add photos" onPost={() => {}} />));
    const radio = (name: string) =>
      [...container.querySelectorAll("[role=radio]")].find((b) => b.textContent === name)!;
    expect(radio("Albums").getAttribute("aria-checked")).toBe("true");
    expect(radio("All").getAttribute("aria-checked")).toBe("false");
    expect(button("Add photos")).toBeDefined();
    act(() => button("All")!.click());
    expect(navigate).toHaveBeenLastCalledWith("/community/gallery");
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
