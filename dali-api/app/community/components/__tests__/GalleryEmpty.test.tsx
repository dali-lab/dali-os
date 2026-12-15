import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/community/components/GalleryNavRow", () => ({
  GalleryPostButton: ({ label }: { label?: string }) => <button type="button">{label ?? "Post"}</button>,
}));

import { EmptyAlbum, EmptyFeed } from "../GalleryEmpty";

const noop = () => {};

describe("EmptyFeed", () => {
  it("pictures an empty lab feed with a first-post action", () => {
    const out = renderToStaticMarkup(<EmptyFeed mine={false} q="" contentSearch={false} onPost={noop} />);
    expect(out).toContain('data-empty-state-art="photo"');
    expect(out).toContain("Nothing posted yet");
    expect(out).toContain("Post the first one");
  });

  it("speaks to the viewer on their own feed", () => {
    const out = renderToStaticMarkup(<EmptyFeed mine q="" contentSearch={false} onPost={noop} />);
    expect(out).toContain("You haven&#x27;t posted yet");
    expect(out).toContain("Post a photo");
  });

  it("shows the search state for a query with no matches", () => {
    const out = renderToStaticMarkup(<EmptyFeed mine={false} q="sunset" contentSearch onPost={noop} />);
    expect(out).toContain('data-empty-state-art="search"');
    expect(out).not.toContain('data-empty-state-art="photo"');
  });
});

describe("EmptyAlbum", () => {
  it("pictures an empty album with an add action", () => {
    const out = renderToStaticMarkup(<EmptyAlbum q="" onPost={noop} />);
    expect(out).toContain('data-empty-state-art="photo-grid"');
    expect(out).toContain("No photos in this album yet");
    expect(out).toContain("Add photos");
  });

  it("shows the search state when a query matches nothing in the album", () => {
    const out = renderToStaticMarkup(<EmptyAlbum q="dock" onPost={noop} />);
    expect(out).toContain('data-empty-state-art="search"');
    expect(out).toContain("No photos in this album match &quot;dock&quot;.");
    expect(out).not.toContain("Add photos");
  });
});
