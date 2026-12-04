import { beforeEach, describe, expect, it, vi } from "vitest";

const viewer = { id: "me", core: false, name: "Maya" };
const gallery = vi.hoisted(() => ({
  requireGalleryViewer: vi.fn(),
  galleryTermWindow: vi.fn(),
  loadGalleryFilters: vi.fn(),
}));
vi.mock("~/community/lib/gallery.server", () => gallery);

import { loader } from "../community.gallery.filters";

const call = (url: string) => loader({ request: new Request(`http://x${url}`) } as never);

beforeEach(() => {
  vi.clearAllMocks();
  gallery.requireGalleryViewer.mockResolvedValue(viewer);
  gallery.loadGalleryFilters.mockResolvedValue({ people: [], terms: [] });
});

describe("gallery filters loader", () => {
  it("requires a gallery viewer", async () => {
    gallery.requireGalleryViewer.mockRejectedValue(new Response(null, { status: 401 }));
    await expect(call("/community/gallery/filters")).rejects.toBeInstanceOf(Response);
    expect(gallery.loadGalleryFilters).not.toHaveBeenCalled();
  });

  it("narrows by the person and term that are on", async () => {
    const window = { code: "24S", from: new Date(0), to: null };
    gallery.galleryTermWindow.mockResolvedValue(window);
    expect(await call("/community/gallery/filters?by=u1&term=24S")).toEqual({ people: [], terms: [] });
    expect(gallery.galleryTermWindow).toHaveBeenCalledWith("24S");
    expect(gallery.loadGalleryFilters).toHaveBeenCalledWith(viewer, { by: "u1", term: window });
  });

  it("lists everything with no filter on", async () => {
    gallery.galleryTermWindow.mockResolvedValue(null);
    await call("/community/gallery/filters");
    expect(gallery.loadGalleryFilters).toHaveBeenCalledWith(viewer, { by: null, term: null });
  });
});
