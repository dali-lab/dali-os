import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/stories.server", () => ({ requireStoriesViewer: vi.fn() }));
vi.mock("~/blog/lib/blog-post.server", () => ({ loadBlogFeedPage: vi.fn() }));

import { requireStoriesViewer } from "~/lib/stories.server";
import { loadBlogFeedPage } from "~/blog/lib/blog-post.server";
import { loader } from "~/routes/api.blog-posts";

function call(query = "") {
  const request = new Request(`http://localhost/api/blog-posts${query}`);
  return loader({ request, params: {}, context: {} } as any) as Promise<Response>;
}

describe("GET /api/blog-posts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireStoriesViewer).mockResolvedValue({ user: { sub: "u1" }, core: false } as any);
    vi.mocked(loadBlogFeedPage).mockResolvedValue({ items: [], nextCursor: null });
  });

  it("runs the same viewer gate as the front page and loads nothing when it throws", async () => {
    vi.mocked(requireStoriesViewer).mockRejectedValue(new Response("Not found", { status: 404 }));
    await expect(call()).rejects.toMatchObject({ status: 404 });
    expect(loadBlogFeedPage).not.toHaveBeenCalled();
  });

  it("loads the first page for the viewer without a cursor", async () => {
    await call();
    expect(loadBlogFeedPage).toHaveBeenCalledWith("u1", null);
  });

  it("passes the cursor through and returns the page as JSON", async () => {
    vi.mocked(loadBlogFeedPage).mockResolvedValue({ items: [], nextCursor: "x|y" });
    const res = await call("?cursor=2026-10-01T00:00:00.000Z%7Cp1");
    expect(loadBlogFeedPage).toHaveBeenCalledWith("u1", "2026-10-01T00:00:00.000Z|p1");
    expect(await res.json()).toEqual({ items: [], nextCursor: "x|y" });
  });
});
