import { beforeEach, describe, expect, it, vi } from "vitest";

const viewer = { id: "me", core: false, name: "Maya" };
const spring = vi.hoisted(() => ({ code: "24S", from: new Date("2024-03-25T00:00:00Z"), to: new Date("2024-06-20T00:00:00Z") }));
const gallery = vi.hoisted(() => ({
  requireGalleryViewer: vi.fn(),
  loadGalleryPage: vi.fn(),
  firstPostAt: vi.fn(async () => null),
  searchGalleryPeople: vi.fn(async () => []),
  loadGalleryPerson: vi.fn(async () => null),
  galleryAction: vi.fn(),
  parseFeedQuery: async (url: URL) => {
    const code = url.searchParams.get("term");
    const term = code === "24S" ? spring : null;
    return {
      by: url.searchParams.get("by") || null,
      term,
      q: url.searchParams.get("q") ?? "",
      cursor: url.searchParams.get("cursor") || null,
      album: url.searchParams.get("album") || null,
      badTerm: Boolean(code) && !term,
    };
  },
  galleryTermWindow: vi.fn(),
  loadGalleryFilters: vi.fn(),
}));
const albums = vi.hoisted(() => ({
  loadAlbumHeader: vi.fn(),
  loadAlbumsGrid: vi.fn(),
  loadYearAgo: vi.fn(async () => null),
  searchAlbums: vi.fn(),
}));
const zip = vi.hoisted(() => ({ albumZipResponse: vi.fn() }));
const limit = vi.hoisted(() => ({ checkRateLimit: vi.fn((): Response | null => null) }));
const s3 = vi.hoisted(() => ({ isS3Configured: vi.fn(() => true) }));

vi.mock("~/community/lib/gallery.server", () => gallery);
vi.mock("~/community/lib/gallery-albums.server", () => albums);
vi.mock("~/community/lib/gallery-zip.server", () => zip);
vi.mock("~/lib/rate-limit", () => limit);
vi.mock("~/lib/s3.server", () => s3);
vi.mock("~/community/components/GalleryMasonry", () => ({ GalleryMasonry: () => null }));
vi.mock("~/community/components/GalleryNavRow", () => ({ GalleryNavRow: () => null, GalleryPostButton: () => null }));
vi.mock("~/community/components/NewGalleryPostsDialog", () => ({ NewGalleryPostsDialog: () => null }));

import { loader } from "../community.gallery";
import { loader as searchLoader } from "../community.gallery.albums";
import { loader as downloadLoader } from "../community.gallery.albums.$albumId.download";

const call = (url: string) => loader({ request: new Request(`http://x${url}`) } as never);

beforeEach(() => {
  vi.clearAllMocks();
  gallery.requireGalleryViewer.mockResolvedValue(viewer);
  gallery.loadGalleryPage.mockResolvedValue({ posts: [], tiles: [], nextCursor: null });
  albums.loadYearAgo.mockResolvedValue(null);
  limit.checkRateLimit.mockReturnValue(null);
  s3.isS3Configured.mockReturnValue(true);
});

describe("gallery loader", () => {
  it("folds All and loads the year-ago strip on the first page", async () => {
    await call("/community/gallery");
    expect(gallery.loadGalleryPage).toHaveBeenCalledWith(viewer, expect.objectContaining({ album: null }), { fold: true });
    expect(albums.loadYearAgo).toHaveBeenCalledWith(viewer);
  });

  it("neither folds nor shows the strip for a person, a term or a search", async () => {
    for (const url of ["?by=me", "?by=u1", "?term=24S", "?q=demo"]) {
      gallery.loadGalleryPage.mockClear();
      albums.loadYearAgo.mockClear();
      await call(`/community/gallery${url}`);
      expect(gallery.loadGalleryPage.mock.calls[0][2]).toEqual({ fold: false });
      expect(albums.loadYearAgo).not.toHaveBeenCalled();
    }
  });

  it("skips the year-ago strip on later pages", async () => {
    await call("/community/gallery?cursor=abc");
    expect(albums.loadYearAgo).not.toHaveBeenCalled();
  });

  it("redirects an unknown or deleted album to the feed", async () => {
    albums.loadAlbumHeader.mockResolvedValue(null);
    const thrown = await call("/community/gallery?album=gone").catch((r) => r);
    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get("Location")).toBe("/community/gallery");
    expect(gallery.loadGalleryPage).not.toHaveBeenCalled();
  });

  it("filters to a term and hands the page its code", async () => {
    const out = (await call("/community/gallery?by=u1&term=24S")) as { query: { term: unknown; by: unknown } };
    expect(gallery.loadGalleryPage).toHaveBeenCalledWith(
      viewer,
      expect.objectContaining({ by: "u1", term: spring }),
      { fold: false },
    );
    expect(out.query).toMatchObject({ by: "u1", term: "24S" });
  });

  it("drops a term that names no term, keeping the other filters", async () => {
    const thrown = await call("/community/gallery?by=u1&term=99W&q=cake").catch((r) => r);
    expect((thrown as Response).status).toBe(302);
    expect((thrown as Response).headers.get("Location")).toBe("/community/gallery?by=u1&q=cake");
    expect(gallery.loadGalleryPage).not.toHaveBeenCalled();
  });

  it("shows an album unfolded, combines it with search and ignores person and term filters", async () => {
    const header = { id: "al1", title: "Technigala 26F", count: 117 };
    albums.loadAlbumHeader.mockResolvedValue(header);
    const out = (await call("/community/gallery?album=al1&term=24S&by=u1&q=cake")) as { album: unknown; query: unknown };
    expect(out.album).toEqual(header);
    expect(gallery.loadGalleryPage).toHaveBeenCalledWith(
      viewer,
      { by: null, term: null, q: "cake", cursor: null, album: "al1" },
      { fold: false },
    );
    expect(albums.loadYearAgo).not.toHaveBeenCalled();
  });

  it("returns the albums grid for view=albums without loading the feed", async () => {
    albums.loadAlbumsGrid.mockResolvedValue({ albums: [{ id: "al1" }], nextCursor: "24" });
    const out = (await call("/community/gallery?view=albums&cursor=0")) as Record<string, unknown>;
    expect(albums.loadAlbumsGrid).toHaveBeenCalledWith(viewer, "0");
    expect(out).toMatchObject({ view: "albums", albums: [{ id: "al1" }], albumsNextCursor: "24", posts: [], tiles: [] });
    expect(gallery.loadGalleryPage).not.toHaveBeenCalled();
  });

  it("keeps the feed fields the existing page reads", async () => {
    const out = (await call("/community/gallery")) as Record<string, unknown>;
    expect(out).toMatchObject({ view: "feed", posts: [], tiles: [], nextCursor: null, albums: null });
    expect(out).toHaveProperty("firstPostAt");
    expect(out).toHaveProperty("people");
    expect(out).toHaveProperty("person");
    expect(out).toHaveProperty("userId", "me");
  });
});

describe("album search route", () => {
  it("returns matching albums for the combobox", async () => {
    albums.searchAlbums.mockResolvedValue([{ id: "al1", title: "Technigala 26F", count: 117 }]);
    const out = await searchLoader({ request: new Request("http://x/community/gallery/albums?q=tech") } as never);
    expect(albums.searchAlbums).toHaveBeenCalledWith(viewer, "tech");
    expect(out).toEqual({ albums: [{ id: "al1", title: "Technigala 26F", count: 117 }] });
  });
});

describe("album download route", () => {
  const run = () =>
    downloadLoader({ request: new Request("http://x/community/gallery/albums/al1/download"), params: { albumId: "al1" } } as never);

  it("streams the zip", async () => {
    const res = new Response("zip");
    zip.albumZipResponse.mockResolvedValue(res);
    expect(await run()).toBe(res);
    expect(zip.albumZipResponse).toHaveBeenCalledWith(viewer, "al1");
  });

  it("allows 3 an hour per person and returns the limiter's refusal", async () => {
    const refusal = new Response("slow down", { status: 429 });
    limit.checkRateLimit.mockReturnValue(refusal);
    expect(await run()).toBe(refusal);
    expect(limit.checkRateLimit).toHaveBeenCalledWith(expect.any(Request), { max: 3, windowMs: 3_600_000 }, "gallery-zip:me");
    expect(zip.albumZipResponse).not.toHaveBeenCalled();
  });

  it("404s when there is nothing to zip", async () => {
    zip.albumZipResponse.mockResolvedValue(null);
    const thrown = await run().catch((r) => r);
    expect((thrown as Response).status).toBe(404);
  });

  it("503s without file storage", async () => {
    s3.isS3Configured.mockReturnValue(false);
    const thrown = await run().catch((r) => r);
    expect((thrown as Response).status).toBe(503);
  });
});
