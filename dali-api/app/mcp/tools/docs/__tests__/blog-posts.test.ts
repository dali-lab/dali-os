import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    blogPost: { findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
    user: { findMany: vi.fn() },
    page: { findMany: vi.fn() },
    task: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn() }));
vi.mock("~/lib/stories.server", () => ({ storiesAccess: vi.fn() }));
vi.mock("~/blog/lib/blog-post.server", async (orig) => {
  const real = await orig<typeof import("~/blog/lib/blog-post.server")>();
  return {
    ...real,
    findBlogPost: vi.fn(),
    publishBlogPost: vi.fn(),
    unpublishBlogPost: vi.fn(),
    createBlogPost: vi.fn(),
    updateBlogPostDetails: vi.fn(),
  };
});
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/promotion-notify.server", () => ({ adminRecipientIds: vi.fn() }));
vi.mock("~/collab/blocknote-server", () => ({
  blocksToMarkdown: vi.fn(),
  markdownToBlocks: vi.fn(),
}));
vi.mock("~/collab/write", () => ({ replaceCollabDocContent: vi.fn() }));
vi.mock("../../editable-page", () => ({ MAX_MARKDOWN_LENGTH: 300_000 }));

import { prisma } from "~/lib/db.server";
import { isAdmin } from "~/lib/roles";
import { storiesAccess } from "~/lib/stories.server";
import {
  createBlogPost,
  findBlogPost,
  publishBlogPost,
  unpublishBlogPost,
  updateBlogPostDetails,
} from "~/blog/lib/blog-post.server";
import { blocksToMarkdown, markdownToBlocks } from "~/collab/blocknote-server";
import { replaceCollabDocContent } from "~/collab/write";
import {
  LIST_BLOG_POSTS_TOOL,
  READ_BLOG_POST_TOOL,
  MANAGE_BLOG_POST_TOOL,
  runListBlogPosts,
  runReadBlogPost,
  runManageBlogPost,
} from "~/mcp/tools/docs/blog-posts";

const db = prisma as any;
const BLOCKS = [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }];

function post(over: Record<string, unknown> = {}) {
  return {
    id: "p1",
    title: "Hello",
    summary: null,
    excerpt: "From the body",
    customCoverUrl: null,
    coverImageUrl: null,
    contentJson: BLOCKS,
    visibility: "Internal",
    publishedAt: null,
    submittedAt: null,
    authorId: "me",
    author: { firstName: "Sam", lastName: "Lee" },
    ...over,
  };
}

function found(over: Record<string, unknown> = {}, access: Record<string, unknown> = {}) {
  vi.mocked(findBlogPost).mockResolvedValue({
    post: post(over),
    canEdit: true,
    canApprove: false,
    ...access,
  } as any);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(storiesAccess).mockResolvedValue({ core: false });
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(markdownToBlocks).mockResolvedValue(BLOCKS as any);
  vi.mocked(blocksToMarkdown).mockResolvedValue("Hi");
});

describe("scopes", () => {
  it("reads need mcp:read, writes need mcp:write", () => {
    expect(LIST_BLOG_POSTS_TOOL.requiredScope).toBe("mcp:read");
    expect(READ_BLOG_POST_TOOL.requiredScope).toBe("mcp:read");
    expect(MANAGE_BLOG_POST_TOOL.requiredScope).toBe("mcp:write");
  });
});

describe("the Stories gate", () => {
  it("refuses every tool to a caller without Stories access", async () => {
    vi.mocked(storiesAccess).mockResolvedValue(null);
    await expect(runListBlogPosts("me", {})).rejects.toMatchObject({ status: 403 });
    await expect(runReadBlogPost("me", { postId: "p1" })).rejects.toMatchObject({ status: 403 });
    await expect(
      runManageBlogPost("me", { action: "create", title: "Hello" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(db.blogPost.findMany).not.toHaveBeenCalled();
    expect(createBlogPost).not.toHaveBeenCalled();
  });
});

describe("list_blog_posts", () => {
  it("lists what the front page would, with the author's summary over the excerpt", async () => {
    db.blogPost.findMany.mockResolvedValue([
      post({ id: "pub", publishedAt: new Date("2026-10-01T00:00:00Z"), authorId: "other", summary: "Picked" }),
      post({ id: "mine" }),
    ]);
    const res = await runListBlogPosts("me", {});
    expect(db.blogPost.findMany.mock.calls[0][0].where.AND[0].OR).toEqual(
      expect.arrayContaining([{ publishedAt: { not: null } }]),
    );
    expect(res.posts).toEqual([
      expect.objectContaining({ id: "pub", status: "published", mine: false, excerpt: "Picked", author: "Sam Lee" }),
      expect.objectContaining({ id: "mine", status: "draft", mine: true, excerpt: "From the body" }),
    ]);
  });

  it("only an Admin is listed posts waiting for approval", async () => {
    db.blogPost.findMany.mockResolvedValue([]);
    await runListBlogPosts("me", {});
    expect(db.blogPost.findMany.mock.calls[0][0].where.AND[0].OR).not.toContainEqual({ submittedAt: { not: null } });

    vi.mocked(isAdmin).mockResolvedValue(true);
    await runListBlogPosts("me", {});
    expect(db.blogPost.findMany.mock.calls[1][0].where.AND[0].OR).toContainEqual({ submittedAt: { not: null } });
  });

  it("filters by status in the query, before the page is cut", async () => {
    db.blogPost.findMany.mockResolvedValue([]);
    await runListBlogPosts("me", { status: "draft" });
    expect(db.blogPost.findMany.mock.calls[0][0].where.AND).toContainEqual({ publishedAt: null, submittedAt: null });
    await runListBlogPosts("me", { status: "review" });
    expect(db.blogPost.findMany.mock.calls[1][0].where.AND).toContainEqual({
      publishedAt: null,
      submittedAt: { not: null },
    });
    await runListBlogPosts("me", { status: "published" });
    expect(db.blogPost.findMany.mock.calls[2][0].where.AND).toContainEqual({ publishedAt: { not: null } });
  });

  it("pages with an id tiebreak, the last page has no cursor", async () => {
    db.blogPost.count.mockResolvedValue(3);
    db.blogPost.findMany.mockResolvedValueOnce([post({ id: "a" }), post({ id: "b" }), post({ id: "c" })]);
    const first = await runListBlogPosts("me", { limit: 2 });
    expect(db.blogPost.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 3 });
    expect(db.blogPost.findMany.mock.calls[0][0].orderBy.at(-1)).toEqual({ id: "asc" });
    expect(first.posts.map((p) => p.id)).toEqual(["a", "b"]);
    expect(first.page).toMatchObject({ hasMore: true, limit: 2, total: 3 });

    db.blogPost.findMany.mockResolvedValueOnce([post({ id: "c" })]);
    const second = await runListBlogPosts("me", { limit: 2, cursor: first.page.nextCursor! });
    expect(db.blogPost.findMany.mock.calls[1][0]).toMatchObject({ skip: 2, take: 3 });
    expect(second.posts.map((p) => p.id)).toEqual(["c"]);
    expect(second.page).toMatchObject({ nextCursor: null, hasMore: false });
  });
});

describe("read_blog_post", () => {
  it("returns the body as Markdown", async () => {
    found();
    const res = await runReadBlogPost("me", { postId: "p1" });
    expect(blocksToMarkdown).toHaveBeenCalledWith(BLOCKS, { inlineRefs: true });
    expect(res).toMatchObject({ id: "p1", status: "draft", canEdit: true, markdown: "Hi" });
  });

  it("is not found when the caller can't see the post", async () => {
    vi.mocked(findBlogPost).mockResolvedValue(null);
    await expect(runReadBlogPost("me", { postId: "p1" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("manage_blog_post", () => {
  it("create makes the caller's draft and writes the body through the collab room", async () => {
    vi.mocked(createBlogPost).mockResolvedValue({ id: "new" });
    const res = await runManageBlogPost("me", {
      action: "create",
      title: "  My   post ",
      summary: " ",
      isPublic: true,
      markdown: "Hi",
    });
    expect(createBlogPost).toHaveBeenCalledWith({
      title: "My post",
      summary: null,
      visibility: "Public",
      authorId: "me",
    });
    expect(replaceCollabDocContent).toHaveBeenCalledWith("blogPost:new:body", BLOCKS, "me", "agent");
    expect(markdownToBlocks).toHaveBeenCalledWith("Hi", { inlineRefs: true });
    expect(res).toEqual({ id: "new", status: "draft" });
  });

  it("writes an unknown mention as plain text and returns a warning", async () => {
    vi.mocked(markdownToBlocks).mockResolvedValue([
      { id: "b", type: "paragraph", props: {}, content: [{ type: "mention", props: { id: "u9", label: "Ghost" } }], children: [] },
    ] as any);
    db.user.findMany.mockResolvedValue([]);
    vi.mocked(createBlogPost).mockResolvedValue({ id: "new" });
    const res = await runManageBlogPost("me", { action: "create", title: "T", markdown: "[@Ghost](/members/u9)" });
    expect(replaceCollabDocContent).toHaveBeenCalledWith(
      "blogPost:new:body",
      [expect.objectContaining({ content: [{ type: "text", text: "@Ghost", styles: {} }] })],
      "me",
      "agent",
    );
    expect(res).toEqual({
      id: "new",
      status: "draft",
      warnings: ['No member with id u9: "Ghost" was written as plain text'],
    });
  });

  it("create needs a title", async () => {
    await expect(runManageBlogPost("me", { action: "create" })).rejects.toMatchObject({ status: 400 });
    await expect(runManageBlogPost("me", { action: "create", title: "  " })).rejects.toMatchObject({ status: 400 });
    expect(createBlogPost).not.toHaveBeenCalled();
  });

  it("bad Markdown changes nothing", async () => {
    found();
    vi.mocked(markdownToBlocks).mockRejectedValue(new Error("boom"));
    await expect(
      runManageBlogPost("me", { action: "update", postId: "p1", title: "New", markdown: "x" }),
    ).rejects.toMatchObject({ status: 400 });
    expect(updateBlogPostDetails).not.toHaveBeenCalled();
    expect(replaceCollabDocContent).not.toHaveBeenCalled();
  });

  it("update refuses a reader who can't edit the post", async () => {
    found({ publishedAt: new Date(), authorId: "other" }, { canEdit: false });
    await expect(
      runManageBlogPost("me", { action: "update", postId: "p1", title: "Mine now" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(updateBlogPostDetails).not.toHaveBeenCalled();
  });

  it("update saves details and replaces the body", async () => {
    found();
    await runManageBlogPost("me", { action: "update", postId: "p1", title: "New", markdown: "Hi" });
    expect(updateBlogPostDetails).toHaveBeenCalledWith("p1", { title: "New" }, "me");
    expect(replaceCollabDocContent).toHaveBeenCalledWith("blogPost:p1:body", BLOCKS, "me", "agent");
  });

  it("an author can't change the audience once the post has left draft, an Admin can", async () => {
    found({ submittedAt: new Date() });
    await expect(
      runManageBlogPost("me", { action: "update", postId: "p1", isPublic: true }),
    ).rejects.toMatchObject({ status: 400 });
    expect(updateBlogPostDetails).not.toHaveBeenCalled();

    found({ submittedAt: new Date() }, { canApprove: true });
    await runManageBlogPost("me", { action: "update", postId: "p1", isPublic: true });
    expect(updateBlogPostDetails).toHaveBeenCalledWith("p1", { visibility: "Public" }, "me");
  });

  it("publish reports where the post landed", async () => {
    found();
    vi.mocked(publishBlogPost).mockResolvedValue("review");
    const res = await runManageBlogPost("me", { action: "publish", postId: "p1" });
    expect(publishBlogPost).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }), {
      id: "me",
      canApprove: false,
    });
    expect(res).toEqual({ id: "p1", status: "review" });
  });

  it("unpublish returns the post to a draft", async () => {
    found({ publishedAt: new Date() });
    const res = await runManageBlogPost("me", { action: "unpublish", postId: "p1" });
    expect(unpublishBlogPost).toHaveBeenCalledWith("p1", "me");
    expect(res).toEqual({ id: "p1", status: "draft" });
  });
});
