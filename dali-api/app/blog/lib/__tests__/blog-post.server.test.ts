import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    blogPost: {
      aggregate: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    collabDocument: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/blog/lib/story-cover.server", () => ({
  resolveStoryCover: vi.fn(async (src: string | null) => ({
    coverImageUrl: src ? `signed:${src}` : null,
    coverThumbUrl: src ? `thumb:${src}` : null,
  })),
}));
vi.mock("~/lib/stories.server", () => ({ requireStoriesViewer: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn() }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/promotion-notify.server", () => ({ adminRecipientIds: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { adminRecipientIds } from "~/lib/promotion-notify.server";
import {
  BLOG_FEED_PAGE_SIZE,
  createBlogPost,
  deleteBlogPosts,
  findBlogPost,
  loadBlogFeedPage,
  loadBlogFrontPage,
  moveBlogPostPin,
  pinBlogPostToTop,
  publishBlogPost,
  unpinBlogPost,
  unpublishBlogPost,
  updateBlogPostDetails,
} from "../blog-post.server";

const db = prisma as any;

beforeEach(() => {
  vi.resetAllMocks();
  db.blogPost.update.mockImplementation((args: unknown) => ({ ...(args as object), visibility: "Internal" }));
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(emitMany).mockResolvedValue(undefined);
  vi.mocked(notify).mockResolvedValue(undefined as never);
});

const actor = { kind: "member", userId: "u1" };
const request = new Request("http://localhost/");

describe("findBlogPost", () => {
  const reader = { id: "reader", core: false };

  it("hides a draft from everyone but its author and Core", async () => {
    db.blogPost.findUnique.mockResolvedValue({ id: "p1", authorId: "author", publishedAt: null });
    expect(await findBlogPost(reader, "p1")).toBeNull();
    expect(await findBlogPost({ id: "author", core: false }, "p1")).toMatchObject({ canEdit: true });
    expect(await findBlogPost({ id: "reader", core: true }, "p1")).toMatchObject({ canEdit: true });
  });

  it("lets anyone read a published post, but not edit it", async () => {
    db.blogPost.findUnique.mockResolvedValue({ id: "p1", authorId: "author", publishedAt: new Date() });
    expect(await findBlogPost(reader, "p1")).toMatchObject({ canEdit: false });
  });
});

describe("pinning", () => {
  it("pins ahead of everything already pinned, and only a published post", async () => {
    db.blogPost.aggregate.mockResolvedValue({ _min: { frontPageRank: 2 } });
    db.blogPost.updateMany.mockResolvedValue({ count: 1 });
    await pinBlogPostToTop("p1", "u1", { request });
    expect(db.blogPost.updateMany).toHaveBeenCalledWith({
      where: { id: "p1", publishedAt: { not: null } },
      data: { frontPageRank: 1 },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "blog_post.pin_changed",
      entityId: "p1",
      actor,
      data: { pinned: true },
      request,
    });
  });

  it("emits nothing when the post to pin is not published", async () => {
    db.blogPost.aggregate.mockResolvedValue({ _min: { frontPageRank: null } });
    db.blogPost.updateMany.mockResolvedValue({ count: 0 });
    await pinBlogPostToTop("p1", "u1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("unpins a pinned post and emits the change", async () => {
    db.blogPost.updateMany.mockResolvedValue({ count: 1 });
    await unpinBlogPost("p1", "u1");
    expect(db.blogPost.updateMany).toHaveBeenCalledWith({
      where: { id: "p1", frontPageRank: { not: null } },
      data: { frontPageRank: null },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({ type: "blog_post.pin_changed", data: { pinned: false } }));
  });

  it("emits nothing when the post was not pinned", async () => {
    db.blogPost.updateMany.mockResolvedValue({ count: 0 });
    await unpinBlogPost("p1", "u1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("swaps ranks with the pinned neighbour", async () => {
    db.blogPost.findMany.mockResolvedValue([
      { id: "a", frontPageRank: -1 },
      { id: "b", frontPageRank: 0 },
      { id: "c", frontPageRank: 4 },
    ]);
    await moveBlogPostPin("b", 1, "u1");
    expect(db.blogPost.update).toHaveBeenNthCalledWith(1, { where: { id: "b" }, data: { frontPageRank: 4 } });
    expect(db.blogPost.update).toHaveBeenNthCalledWith(2, { where: { id: "c" }, data: { frontPageRank: 0 } });
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "blog_post.pin_changed", entityId: "b", actor }));
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "blog_post.pin_changed", entityId: "c", actor }));
  });

  it("does nothing at the end of the pinned run or for an unpinned post", async () => {
    db.blogPost.findMany.mockResolvedValue([{ id: "a", frontPageRank: 0 }]);
    await moveBlogPostPin("a", -1, "u1");
    await moveBlogPostPin("zzz", 1, "u1");
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("review", () => {
  const draft = {
    id: "p1",
    title: "Demo night",
    authorId: "author",
    publishedAt: null,
    submittedAt: null,
    author: { firstName: "Ada", lastName: "Lovelace" },
  };

  it("sends a member's post to the admins instead of publishing it", async () => {
    vi.mocked(adminRecipientIds).mockResolvedValue(["admin1", "admin2"]);
    expect(await publishBlogPost(draft, { id: "author", canApprove: false }, { request })).toBe("review");
    expect(db.blogPost.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { submittedAt: expect.any(Date) },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "blog_post.submitted",
      entityId: "p1",
      actor: { kind: "member", userId: "author" },
      data: {},
      request,
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "blog.submitted",
        message: {
          vars: { personName: "Ada Lovelace", itemTitle: "Demo night" },
          link: "/stories/p1",
        },
        recipients: [{ userId: "admin1" }, { userId: "admin2" }],
      }),
    );
  });

  it("does not notify the admins twice for a post already in review", async () => {
    const status = await publishBlogPost(
      { ...draft, submittedAt: new Date() },
      { id: "author", canApprove: false },
    );
    expect(status).toBe("review");
    expect(db.blogPost.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("emits nothing and sends no notification when the submit write throws", async () => {
    vi.mocked(adminRecipientIds).mockResolvedValue(["admin1"]);
    db.blogPost.update.mockRejectedValue(new Error("boom"));
    await expect(publishBlogPost(draft, { id: "author", canApprove: false })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("publishes on an admin's approval and tells the author", async () => {
    const status = await publishBlogPost(
      { ...draft, submittedAt: new Date() },
      { id: "admin1", canApprove: true },
    );
    expect(status).toBe("published");
    expect(db.blogPost.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { publishedAt: expect.any(Date), submittedAt: null },
      select: { visibility: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "blog_post.published",
      entityId: "p1",
      actor: { kind: "member", userId: "admin1" },
      data: { visibility: "Internal" },
      request: undefined,
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "blog.approved", recipients: [{ userId: "author" }] }),
    );
  });

  it("publishes an admin's own post without a notification", async () => {
    expect(await publishBlogPost(draft, { id: "author", canApprove: true })).toBe("published");
    expect(notify).not.toHaveBeenCalled();
  });

  it("clears the review and the pin when a post goes back to a draft", async () => {
    db.blogPost.findUnique.mockResolvedValue({ publishedAt: new Date(), submittedAt: null, frontPageRank: 2 });
    await unpublishBlogPost("p1", "u1", { request });
    expect(db.blogPost.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { publishedAt: null, submittedAt: null, frontPageRank: null },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "blog_post.unpublished",
      entityId: "p1",
      actor,
      data: {},
      request,
    });
  });

  it("emits nothing when the post was already a plain draft", async () => {
    db.blogPost.findUnique.mockResolvedValue({ publishedAt: null, submittedAt: null, frontPageRank: null });
    await unpublishBlogPost("p1", "u1");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("creating, editing and deleting", () => {
  it("creates a draft and emits blog_post.created for the author", async () => {
    db.blogPost.create.mockResolvedValue({ id: "new" });
    expect(await createBlogPost({ authorId: "u1", title: "Hi", summary: null, visibility: "Public", request })).toEqual({ id: "new" });
    expect(db.blogPost.create).toHaveBeenCalledWith({
      data: { title: "Hi", authorId: "u1", summary: null, visibility: "Public" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "blog_post.created",
      entityId: "new",
      actor,
      data: {},
      request,
    });
  });

  it("names the fields changed, without the audience", async () => {
    db.blogPost.findUnique.mockResolvedValue({ visibility: "Internal" });
    await updateBlogPostDetails("p1", { title: "T", summary: null }, "u1", { request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "blog_post.updated",
      entityId: "p1",
      actor,
      data: { fields: ["title", "summary"] },
      request,
    });
  });

  it("emits the audience change on its own, with the old audience for the audit", async () => {
    db.blogPost.findUnique.mockResolvedValue({ visibility: "Internal" });
    await updateBlogPostDetails("p1", { visibility: "Public" }, "u1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "blog_post.visibility_changed",
      entityId: "p1",
      actor,
      data: { visibility: "Public" },
      auditMetadata: { from: "Internal" },
      request: undefined,
    });
  });

  it("emits nothing for an audience that did not change, or when the write throws", async () => {
    db.blogPost.findUnique.mockResolvedValue({ visibility: "Public" });
    await updateBlogPostDetails("p1", { visibility: "Public" }, "u1");
    expect(emit).not.toHaveBeenCalled();
    db.blogPost.update.mockRejectedValue(new Error("boom"));
    await expect(updateBlogPostDetails("p1", { title: "T" }, "u1")).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("deletes the posts with their collab rooms and emits one deleted event per post removed", async () => {
    db.blogPost.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    await deleteBlogPosts(["a", "b", "gone"], "u1", { request });
    expect(db.collabDocument.deleteMany).toHaveBeenCalledWith({
      where: { name: { in: ["blogPost:a:body", "blogPost:b:body", "blogPost:gone:body"] } },
    });
    expect(db.blogPost.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a", "b"] } } });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(db, [
      { type: "blog_post.deleted", entityId: "a", actor, data: {}, request },
      { type: "blog_post.deleted", entityId: "b", actor, data: {}, request },
    ]);
  });
});

describe("the front page feed", () => {
  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    title: `Post ${id}`,
    excerpt: "",
    summary: null,
    coverImageUrl: null,
    customCoverUrl: null,
    visibility: "Private",
    publishedAt: new Date("2026-10-01T12:00:00Z"),
    submittedAt: null,
    frontPageRank: null,
    authorId: "author",
    author: { firstName: "Ada", lastName: "Tester" },
    ...extra,
  });

  it("pages only unpinned published posts on (publishedAt, id) with one extra row to find the end", async () => {
    db.blogPost.findMany.mockResolvedValue([]);
    await loadBlogFeedPage("viewer", null);
    expect(db.blogPost.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { publishedAt: { not: null }, frontPageRank: null },
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        take: BLOG_FEED_PAGE_SIZE + 1,
      }),
    );
  });

  it("continues strictly after the cursor and hands back the next one when more remain", async () => {
    const rows = Array.from({ length: BLOG_FEED_PAGE_SIZE + 1 }, (_, i) =>
      row(`p${i}`, { publishedAt: new Date(Date.UTC(2026, 9, 1, 12, 0, 59 - i)) }),
    );
    db.blogPost.findMany.mockResolvedValue(rows);
    const page = await loadBlogFeedPage("viewer", "2026-10-02T00:00:00.000Z|p99");
    const where = db.blogPost.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { publishedAt: { lt: new Date("2026-10-02T00:00:00.000Z") } },
      { publishedAt: new Date("2026-10-02T00:00:00.000Z"), id: { lt: "p99" } },
    ]);
    expect(page.items).toHaveLength(BLOG_FEED_PAGE_SIZE);
    expect(page.nextCursor).toBe(`${rows[BLOG_FEED_PAGE_SIZE - 1].publishedAt.toISOString()}|p${BLOG_FEED_PAGE_SIZE - 1}`);
  });

  it("ends the feed on a short page", async () => {
    db.blogPost.findMany.mockResolvedValue([row("p1")]);
    expect(await loadBlogFeedPage("viewer", null)).toMatchObject({ nextCursor: null });
  });

  it("marks the viewer's own posts and the pinned ones", async () => {
    db.blogPost.findMany.mockResolvedValue([row("p1", { authorId: "viewer" })]);
    const { items } = await loadBlogFeedPage("viewer", null);
    expect(items[0]).toMatchObject({ id: "p1", mine: true, pinned: false, status: "published", author: "Ada Tester" });
  });

  it("signs each listed post's cover, the custom one first", async () => {
    db.blogPost.findMany.mockResolvedValue([
      row("p1", { customCoverUrl: "/custom.png", coverImageUrl: "/first.png" }),
      row("p2", { customCoverUrl: null, coverImageUrl: null }),
    ]);
    const { items } = await loadBlogFeedPage("viewer", null);
    expect(items[0]).toMatchObject({ coverImageUrl: "signed:/custom.png", coverThumbUrl: "thumb:/custom.png" });
    expect(items[1]).toMatchObject({ coverImageUrl: null, coverThumbUrl: null });
  });

  it("lists every pinned post first, then the first feed page, and keeps drafts and review items whole", async () => {
    const pinned = [row("pin1", { frontPageRank: 1 }), row("pin2", { frontPageRank: 2 })];
    const unpublished = [
      row("review1", { publishedAt: null, submittedAt: new Date(), authorId: "someone" }),
      row("mine-review", { publishedAt: null, submittedAt: new Date(), authorId: "viewer" }),
      row("draft1", { publishedAt: null, authorId: "viewer" }),
    ];
    db.blogPost.findMany.mockImplementation(async (args: any) => {
      if (args.where.frontPageRank?.not === null) return pinned;
      if (args.where.publishedAt === null) return unpublished;
      return [row("feed1")];
    });
    const page = await loadBlogFrontPage("viewer", true);
    expect(page.published.map((p) => p.id)).toEqual(["pin1", "pin2", "feed1"]);
    expect(page.toReview.map((p) => p.id)).toEqual(["review1"]);
    expect(page.drafts.map((p) => p.id)).toEqual(["mine-review", "draft1"]);
    expect(page.nextCursor).toBeNull();
    const unpublishedQuery = db.blogPost.findMany.mock.calls.map((c: any) => c[0]).find((a: any) => a.where.publishedAt === null);
    expect(unpublishedQuery.where.OR).toEqual([
      { publishedAt: { not: null } },
      { authorId: "viewer", NOT: expect.anything() },
      { submittedAt: { not: null } },
    ]);
  });

  it("does not ask for posts waiting on approval when the viewer is not an Admin", async () => {
    db.blogPost.findMany.mockResolvedValue([]);
    await loadBlogFrontPage("viewer", false);
    const unpublishedQuery = db.blogPost.findMany.mock.calls.map((c: any) => c[0]).find((a: any) => a.where.publishedAt === null);
    expect(unpublishedQuery.where.OR).not.toContainEqual({ submittedAt: { not: null } });
  });
});
