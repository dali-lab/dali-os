// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/community/lib/gallery.server", () => ({}));
vi.mock("~/community/lib/gallery-albums.server", () => ({}));
vi.mock("~/lib/gallery-embed.server", () => ({ isTextEmbedConfigured: () => false }));
vi.mock("~/community/components/GalleryMasonry", () => ({ GalleryMasonry: () => null }));
vi.mock("~/community/components/GalleryNavRow", () => ({ GalleryNavRow: () => null, GalleryPostButton: () => null }));
vi.mock("~/community/components/NewGalleryPostsDialog", () => ({ NewGalleryPostsDialog: () => null }));

const { default: CommunityGallery } = await import("../community.gallery");
const { ActivitiesProvider } = await import("~/components/activities/ActivitiesProvider");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const HUNT = {
  id: "h1",
  kind: "scavenger_hunt" as const,
  name: "27W hunt",
  endsAt: "2027-01-13T01:00:00.000Z",
  overlay: { spots: ["gallery-albums"] },
  progressLabel: null,
};

const albumsView = (albums: unknown[]) => ({
  total: null,
  contentSearch: false,
  posts: [],
  tiles: [],
  nextCursor: null,
  firstPostAt: null,
  people: [],
  person: null,
  album: null,
  yearAgo: null,
  query: { by: null, term: null, q: "", cursor: null, album: null },
  view: "albums",
  albums,
  albumsNextCursor: null,
  userId: "me",
  core: false,
});

async function mount(data: unknown) {
  const Stub = createRoutesStub([
    {
      path: "/community/gallery",
      loader: () => data,
      Component: () => createElement(ActivitiesProvider, { activities: [HUNT], children: createElement(CommunityGallery) }),
    },
    { path: "/api/activities/:id/spots/:spot", loader: () => ({ code: "ALBUMS" }) },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/community/gallery?view=albums"] })));
  await act(async () => {});
  await act(async () => {});
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("gallery albums hunt spot", () => {
  it("shows the hidden code even when there are no albums yet", async () => {
    await mount(albumsView([]));
    expect(container.textContent).toContain("No albums yet");
    expect(container.querySelector("[data-hunt-spot='gallery-albums']")).not.toBeNull();
  });
});
