import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { findMany: vi.fn(), findUnique: vi.fn() },
  term: { findUnique: vi.fn(), findFirst: vi.fn() },
  galleryPost: {
    groupBy: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    createManyAndReturn: vi.fn(),
    delete: vi.fn(),
    updateManyAndReturn: vi.fn(),
    count: vi.fn(),
  },
  galleryReaction: { deleteMany: vi.fn(), upsert: vi.fn(), findMany: vi.fn(async () => [] as { emoji: string }[]) },
  customEmoji: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []) },
  galleryComment: { create: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
  galleryReport: { upsert: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(),
  $queryRawUnsafe: vi.fn(),
}));
const notify = vi.hoisted(() => vi.fn());
const mentions = vi.hoisted(() => ({
  extractHandlesFromText: vi.fn((text: string) =>
    [...text.matchAll(/@([a-z0-9_]+)/gi)].map((m) => m[1].toLowerCase()),
  ),
  resolveHandles: vi.fn(async (_handles: string[]): Promise<string[]> => []),
  notifyMentions: vi.fn(),
}));
const s3 = vi.hoisted(() => ({
  isS3Configured: vi.fn(() => false),
  getDownloadUrl: vi.fn(async (key: string) => `https://s3.test/${key}`),
}));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({ notify }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/lib/s3.server", () => s3);
vi.mock("~/lib/mentions.server", () => mentions);
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: vi.fn(() => null) }));
vi.mock("~/community/lib/community.server", () => ({ requireCommunityViewer: vi.fn() }));

import { emit, emitMany } from "~/lib/events/emit.server";
import {
  countNewerPosts,
  galleryAction,
  galleryDownloadUrl,
  galleryImageUrl,
  loadGalleryPerson,
  searchGalleryPeople,
  loadGalleryFilters,
  loadGalleryPage,
  loadGalleryPost,
  parseFeedQuery,
  visibleTo,
  type GalleryViewer,
} from "../gallery.server";
import { GALLERY_PAGE_SIZE } from "../gallery";

const member: GalleryViewer = { id: "me", core: false, name: "Maya Chen" };
const core: GalleryViewer = { id: "core1", core: true, name: "Core Person" };
const UUID = "0b8f4a52-6a51-4c3e-9d5b-2f1a7c9e8d10";

function post(fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return new Request("http://x/community/gallery", { method: "POST", body: form });
}

async function run(fields: Record<string, string>, viewer = member) {
  const res = await galleryAction(post(fields), viewer);
  // data() wraps failures; successes are plain objects.
  return "init" in (res as object)
    ? { status: (res as { init: { status: number } }).init.status, ...(res as { data: object }).data }
    : { status: 200, ...(res as object) };
}

beforeEach(() => {
  vi.clearAllMocks();
  s3.isS3Configured.mockReturnValue(false);
  db.galleryPost.findFirst.mockResolvedValue({ id: "p1", authorId: "author", caption: "Demo day" });
  db.galleryReaction.deleteMany.mockResolvedValue({ count: 0 });
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.galleryPost.createManyAndReturn.mockImplementation(async ({ data }: { data: unknown[] }) =>
    data.map((_, i) => ({ id: `n${i}` })),
  );
  db.galleryPost.updateManyAndReturn.mockResolvedValue([{ id: "p1" }]);
  db.galleryComment.create.mockResolvedValue({ id: "c1" });
  db.galleryComment.findFirst.mockResolvedValue({ id: "c1", postId: "p1" });
  db.galleryReport.count.mockResolvedValue(1);
});

describe("visibleTo", () => {
  it("lets members see live posts and their own hidden ones, but not ones they reported", () => {
    expect(visibleTo(member)).toEqual({
      OR: [{ hiddenAt: null }, { authorId: "me" }],
      reports: { none: { reporterId: "me" } },
    });
  });

  it("shows Core everything", () => {
    expect(visibleTo(core)).toEqual({});
  });
});

const spring = { startDate: new Date("2024-03-25T00:00:00Z"), sortKey: 20242 };
const summerStart = new Date("2024-06-20T00:00:00Z");

describe("parseFeedQuery", () => {
  it("reads by, q and cursor", async () => {
    expect(await parseFeedQuery(new URL("http://x/g?by=u7&q=%20demo%20&cursor=c1"))).toEqual({
      by: "u7",
      term: null,
      q: "demo",
      cursor: "c1",
      album: null,
      badTerm: false,
    });
    expect((await parseFeedQuery(new URL("http://x/g?album=a1"))).album).toBe("a1");
    expect(db.term.findUnique).not.toHaveBeenCalled();
  });

  it("no longer reads show=mine", async () => {
    expect(await parseFeedQuery(new URL("http://x/g?show=mine"))).toMatchObject({ by: null });
  });

  it("turns a term code into the window up to the next term's start", async () => {
    db.term.findUnique.mockResolvedValue(spring);
    db.term.findFirst.mockResolvedValue({ startDate: summerStart });
    const query = await parseFeedQuery(new URL("http://x/g?term=24s"));
    expect(db.term.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { code: "24S" } }));
    expect(db.term.findFirst.mock.calls[0][0]).toMatchObject({ where: { sortKey: { gt: 20242 } }, orderBy: { sortKey: "asc" } });
    expect(query).toMatchObject({ term: { code: "24S", from: spring.startDate, to: summerStart }, badTerm: false });
  });

  it("leaves the latest term open-ended", async () => {
    db.term.findUnique.mockResolvedValue(spring);
    db.term.findFirst.mockResolvedValue(null);
    expect((await parseFeedQuery(new URL("http://x/g?term=24S"))).term).toMatchObject({ to: null });
  });

  it("flags a term that doesn't exist or isn't a term code", async () => {
    db.term.findUnique.mockResolvedValue(null);
    expect(await parseFeedQuery(new URL("http://x/g?term=99W"))).toMatchObject({ term: null, badTerm: true });
    db.term.findUnique.mockClear();
    expect(await parseFeedQuery(new URL("http://x/g?term=spring"))).toMatchObject({ term: null, badTerm: true });
    expect(db.term.findUnique).not.toHaveBeenCalled();
  });
});

const rowFor = (id: string, thumbKey: string | null = null, displayKey: string | null = null) => ({
  id,
  imageKey: `uploads/gallery/a/${UUID}-x.jpg`,
  displayKey,
  thumbKey,
  width: 4,
  height: 3,
  color: "#000000",
  caption: null,
  hiddenAt: null,
  createdAt: new Date("2026-10-01T00:00:00Z"),
  takenAt: null,
  feedAt: new Date("2026-10-01T00:00:00Z"),
  author: { id: "a", firstName: "Ann", lastName: "Lee", photoUrl: null, classYear: 2027 },
  reactions: [],
  _count: { comments: 0 },
});

describe("loadGalleryPage", () => {
  it("filters to a person and a term, matches every search word, and pages by cursor", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    const term = { code: "24S", from: spring.startDate, to: summerStart };
    await loadGalleryPage(member, { by: "me", term, q: "demo maya", cursor: "c1" });
    const args = db.galleryPost.findMany.mock.calls[0][0];
    expect(args.where.AND).toEqual([
      visibleTo(member),
      { authorId: "me" },
      { feedAt: { gte: spring.startDate, lt: summerStart } },
      ...["demo", "maya"].map((word) => ({
        OR: [
          { caption: { contains: word, mode: "insensitive" } },
          { author: { firstName: { contains: word, mode: "insensitive" } } },
          { author: { lastName: { contains: word, mode: "insensitive" } } },
          { album: { title: { contains: word, mode: "insensitive" } } },
        ],
      })),
    ]);
    expect(args).toMatchObject({ cursor: { id: "c1" }, skip: 1, take: GALLERY_PAGE_SIZE + 1 });
  });

  it("orders by when photos were taken, then when they were posted", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    await loadGalleryPage(member, { by: null, q: "", cursor: null });
    expect(db.galleryPost.findMany.mock.calls[0][0].orderBy).toEqual([
      { feedAt: "desc" },
      { createdAt: "desc" },
      { id: "desc" },
    ]);
  });

  it("gives each tile its taken date and sort time", async () => {
    const taken = new Date("2019-03-04T23:22:05Z");
    db.galleryPost.findMany.mockResolvedValue([{ ...rowFor("old"), takenAt: taken, feedAt: taken }, rowFor("new")]);
    const { posts } = await loadGalleryPage(member, { by: null, q: "", cursor: null });
    expect(posts.map((p) => [p.takenAt, p.feedAt])).toEqual([
      ["2019-03-04T23:22:05.000Z", "2019-03-04T23:22:05.000Z"],
      [null, "2026-10-01T00:00:00.000Z"],
    ]);
  });

  it("returns a next cursor only when there is another page", async () => {
    db.galleryPost.findMany.mockResolvedValue(
      Array.from({ length: GALLERY_PAGE_SIZE + 1 }, (_, i) => rowFor(`p${i}`)),
    );
    const full = await loadGalleryPage(member, { by: null, q: "", cursor: null });
    expect(full.posts).toHaveLength(GALLERY_PAGE_SIZE);
    expect(full.nextCursor).toBe(`p${GALLERY_PAGE_SIZE - 1}`);

    db.galleryPost.findMany.mockResolvedValue([rowFor("only")]);
    const last = await loadGalleryPage(member, { by: null, q: "", cursor: null });
    expect(last.nextCursor).toBeNull();
    expect(last.posts[0]).toMatchObject({
      id: "only",
      imageUrl: `/api/upload/raw?key=${encodeURIComponent(`uploads/gallery/a/${UUID}-x.jpg`)}`,
      author: { name: "Ann Lee", classYear: 2027 },
      hidden: false,
      mine: false,
      canModerate: false,
    });
  });

  it("signs a cacheable link to the thumbnail when there is one", async () => {
    s3.isS3Configured.mockReturnValue(true);
    const thumb = `uploads/gallery/a/${UUID}-thumb.webp`;
    db.galleryPost.findMany.mockResolvedValue([rowFor("t", thumb), rowFor("o")]);
    const { posts } = await loadGalleryPage(member, { by: null, q: "", cursor: null });
    expect(posts.map((p) => p.imageUrl)).toEqual([
      `https://s3.test/${thumb}`,
      `https://s3.test/uploads/gallery/a/${UUID}-x.jpg`,
    ]);
    expect(s3.getDownloadUrl).toHaveBeenCalledWith(thumb, { cacheFor: 3600 });
  });

  it("falls back to the display copy, then the original, when a tile has no thumbnail", async () => {
    s3.isS3Configured.mockReturnValue(true);
    const display = `uploads/gallery/a/${UUID}-display.webp`;
    db.galleryPost.findMany.mockResolvedValue([rowFor("d", null, display), rowFor("o")]);
    const { posts } = await loadGalleryPage(member, { by: null, q: "", cursor: null });
    expect(posts.map((p) => p.imageUrl)).toEqual([
      `https://s3.test/${display}`,
      `https://s3.test/uploads/gallery/a/${UUID}-x.jpg`,
    ]);
  });

  it("leaves out the post a closeup is showing", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    await loadGalleryPage(member, { by: null, q: "", cursor: null, excludeId: "p9" });
    expect(db.galleryPost.findMany.mock.calls[0][0].where.AND).toContainEqual({ id: { not: "p9" } });
  });
});

describe("countNewerPosts", () => {
  it("counts visible posts that sort above the reader's top one", async () => {
    const since = new Date("2026-10-22T12:00:00Z");
    await countNewerPosts(member, since);
    expect(db.galleryPost.count).toHaveBeenCalledWith({
      where: { AND: [visibleTo(member), { feedAt: { gt: since } }] },
    });
  });
});

describe("galleryAction create", () => {
  const photo = (caption: string) => ({
    imageKey: `uploads/gallery/me/${UUID}-a.jpg`,
    width: 10,
    height: 20,
    color: "#112233",
    caption,
  });

  it("makes one post per photo, first photo newest", async () => {
    const res = await run({ intent: "create", posts: JSON.stringify([photo("one"), photo("two")]) });
    expect(res).toMatchObject({ ok: true, created: 2 });
    const rows = db.galleryPost.createManyAndReturn.mock.calls[0][0].data;
    expect(rows.map((r: { caption: string }) => r.caption)).toEqual(["one", "two"]);
    expect(rows.every((r: { authorId: string }) => r.authorId === "me")).toBe(true);
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(db, [
      { type: "gallery_post.created", entityId: "n0", actor: { kind: "member", userId: "me" }, data: { albumId: null }, request: expect.any(Request) },
      { type: "gallery_post.created", entityId: "n1", actor: { kind: "member", userId: "me" }, data: { albumId: null }, request: expect.any(Request) },
    ]);
    expect(rows[0].createdAt.getTime()).toBeGreaterThan(rows[1].createdAt.getTime());
  });

  it("stores the original, display copy and tile keys the composer uploaded", async () => {
    const keys = {
      imageKey: `uploads/gallery-originals/me/${UUID}-a.jpg`,
      displayKey: `uploads/gallery/me/${UUID}-display.webp`,
      thumbKey: `uploads/gallery/me/${UUID}-thumb.webp`,
    };
    const res = await run({ intent: "create", posts: JSON.stringify([{ ...photo("x"), ...keys }]) });
    expect(res).toMatchObject({ ok: true, created: 1 });
    expect(db.galleryPost.createManyAndReturn.mock.calls[0][0].data[0]).toMatchObject(keys);
  });

  it("sorts a photo by when it was taken and the rest by when they were posted", async () => {
    const res = await run({
      intent: "create",
      posts: JSON.stringify([{ ...photo("old"), takenAt: "2019-03-04T23:22:05Z" }, photo("new")]),
    });
    expect(res).toMatchObject({ ok: true, created: 2 });
    const [old, fresh] = db.galleryPost.createManyAndReturn.mock.calls[0][0].data;
    expect(old.takenAt).toEqual(new Date("2019-03-04T23:22:05Z"));
    expect(old.feedAt).toEqual(old.takenAt);
    expect(fresh.takenAt).toBeNull();
    expect(fresh.feedAt).toEqual(fresh.createdAt);
  });

  it("refuses photos uploaded under someone else's prefix", async () => {
    const theirs = { ...photo("x"), imageKey: `uploads/gallery/other/${UUID}-a.jpg` };
    const res = await run({ intent: "create", posts: JSON.stringify([theirs]) });
    expect(res).toMatchObject({ status: 400, ok: false });
    expect(db.galleryPost.createManyAndReturn).not.toHaveBeenCalled();
  });
});

describe("galleryAction react", () => {
  it("adds a reaction and tells the poster", async () => {
    const res = await run({ intent: "react", postId: "p1", emoji: "🔥" });
    expect(res).toMatchObject({ ok: true });
    expect(db.galleryReaction.upsert).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "gallery.reaction",
        recipients: [{ userId: "author" }],
        message: {
          vars: { personName: "Maya Chen", itemDetail: '🔥 "Demo day"' },
          link: "/community/gallery/p1",
        },
      }),
    );
  });

  it("takes a reaction back without notifying", async () => {
    db.galleryReaction.deleteMany.mockResolvedValue({ count: 1 });
    await run({ intent: "react", postId: "p1", emoji: "🔥" });
    expect(db.galleryReaction.upsert).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("doesn't notify you about your own post", async () => {
    db.galleryPost.findFirst.mockResolvedValue({ id: "p1", authorId: "me", caption: null });
    await run({ intent: "react", postId: "p1", emoji: "🔥" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("accepts any standard emoji, not just the quick row", async () => {
    expect(await run({ intent: "react", postId: "p1", emoji: "💩" })).toMatchObject({ ok: true });
  });

  it("rejects text that isn't one emoji", async () => {
    for (const emoji of ["hello", "🔥🔥"]) {
      expect(await run({ intent: "react", postId: "p1", emoji })).toMatchObject({ status: 400 });
    }
    expect(db.galleryReaction.upsert).not.toHaveBeenCalled();
  });

  it("refuses a 21st distinct emoji but still adds to an existing chip", async () => {
    const used = Array.from({ length: 20 }, (_, i) => ({ emoji: i === 0 ? "🔥" : `:e${i}:` }));
    db.galleryReaction.findMany.mockResolvedValue(used);
    expect(await run({ intent: "react", postId: "p1", emoji: "🎉" })).toMatchObject({ status: 409 });
    expect(await run({ intent: "react", postId: "p1", emoji: "🔥" })).toMatchObject({ ok: true });
  });

  it("404s on a post the viewer can't see", async () => {
    db.galleryPost.findFirst.mockResolvedValue(null);
    expect(await run({ intent: "react", postId: "p1", emoji: "🔥" })).toMatchObject({ status: 404 });
  });
});

describe("galleryAction comment", () => {
  it("saves the comment and notifies the poster with its text", async () => {
    await run({ intent: "comment", postId: "p1", body: "  great shot  " });
    expect(db.galleryComment.create).toHaveBeenCalledWith({
      data: { postId: "p1", authorId: "me", body: "great shot" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_comment.created",
      entityId: "c1",
      actor: { kind: "member", userId: "me" },
      data: { postId: "p1" },
      request: expect.any(Request),
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "gallery.comment",
        message: { vars: { personName: "Maya Chen", itemDetail: "great shot" }, link: "/community/gallery/p1" },
      }),
    );
  });

  it("notifies @mentioned people with the shared mention event", async () => {
    mentions.resolveHandles.mockResolvedValueOnce(["leo", "me"]);
    await run({ intent: "comment", postId: "p1", body: "@leo_b look, and @maya" });
    expect(mentions.resolveHandles).toHaveBeenCalledWith(["leo_b", "maya"]);
    expect(mentions.notifyMentions).toHaveBeenCalledWith({
      recipientUserIds: ["leo"],
      actorId: "me",
      link: "/community/gallery/p1",
      copyKey: "mention.comment",
      preview: "@leo_b look, and @maya",
    });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ eventType: "gallery.comment" }));
  });

  it("sends a mentioned poster only the mention", async () => {
    mentions.resolveHandles.mockResolvedValueOnce(["author"]);
    await run({ intent: "comment", postId: "p1", body: "@ann nice" });
    expect(notify).not.toHaveBeenCalled();
    expect(mentions.notifyMentions).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserIds: ["author"] }),
    );
  });

  it("rejects an empty or overlong comment", async () => {
    expect(await run({ intent: "comment", postId: "p1", body: "  " })).toMatchObject({ status: 400 });
    expect(await run({ intent: "comment", postId: "p1", body: "x".repeat(1001) })).toMatchObject({
      status: 400,
    });
  });

  it("lets members delete only their own comments and Core any", async () => {
    await run({ intent: "delete-comment", commentId: "c1" });
    expect(db.galleryComment.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: "c1", authorId: "me" } }));
    await run({ intent: "delete-comment", commentId: "c1" }, core);
    expect(db.galleryComment.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: "c1" } }));
    expect(db.galleryComment.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(emit).toHaveBeenLastCalledWith(db, expect.objectContaining({
      type: "gallery_comment.deleted",
      entityId: "c1",
      actor: { kind: "member", userId: "core1" },
      data: { postId: "p1" },
    }));
  });

  it("deletes and emits nothing for a comment the viewer may not delete", async () => {
    db.galleryComment.findFirst.mockResolvedValue(null);
    await run({ intent: "delete-comment", commentId: "c1" });
    expect(db.galleryComment.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("galleryAction moderation", () => {
  it("deletes only the viewer's own post, Core included", async () => {
    db.galleryPost.findFirst.mockResolvedValue({ id: "p1", albumId: "al1" });
    await run({ intent: "delete", postId: "p1" }, core);
    expect(db.galleryPost.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "p1", authorId: "core1" } }));
    expect(db.galleryPost.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_post.deleted",
      entityId: "p1",
      actor: { kind: "member", userId: "core1" },
      data: { albumId: "al1" },
      request: expect.any(Request),
    });
  });

  it("emits nothing when the post isn't the viewer's", async () => {
    db.galleryPost.findFirst.mockResolvedValue(null);
    await run({ intent: "delete", postId: "p1" });
    expect(db.galleryPost.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("records a report without hiding below the threshold", async () => {
    await run({ intent: "report", postId: "p1", reason: "spam" });
    expect(db.galleryReport.upsert).toHaveBeenCalledWith({
      where: { postId_reporterId: { postId: "p1", reporterId: "me" } },
      create: { postId: "p1", reporterId: "me", reason: "spam" },
      update: { reason: "spam" },
    });
    expect(db.galleryPost.updateManyAndReturn).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("hides the post at the second report as the system", async () => {
    db.galleryReport.count.mockResolvedValue(2);
    await run({ intent: "report", postId: "p1" });
    expect(db.galleryPost.updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: "p1", hiddenAt: null },
      data: { hiddenAt: expect.any(Date) },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_post.hidden",
      entityId: "p1",
      actor: { kind: "system" },
      data: { reason: "reports" },
      request: expect.any(Request),
    });
  });

  it("emits no second hide when the post was already hidden", async () => {
    db.galleryReport.count.mockResolvedValue(3);
    db.galleryPost.updateManyAndReturn.mockResolvedValue([]);
    await run({ intent: "report", postId: "p1" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("won't let you report your own post", async () => {
    db.galleryPost.findFirst.mockResolvedValue({ id: "p1", authorId: "me", caption: null });
    expect(await run({ intent: "report", postId: "p1" })).toMatchObject({ status: 404 });
    expect(db.galleryReport.upsert).not.toHaveBeenCalled();
  });

  it("keeps hide and restore to Core", async () => {
    expect(await run({ intent: "hide", postId: "p1" })).toMatchObject({ status: 403 });
    expect(await run({ intent: "restore", postId: "p1" })).toMatchObject({ status: 403 });
    expect(db.galleryPost.updateManyAndReturn).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("records which Core member hid a post and emits it", async () => {
    await run({ intent: "hide", postId: "p1" }, core);
    expect(db.galleryPost.updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: "p1", hiddenAt: null },
      data: { hiddenAt: expect.any(Date), hiddenById: "core1" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_post.hidden",
      entityId: "p1",
      actor: { kind: "member", userId: "core1" },
      data: { reason: "moderation" },
      request: expect.any(Request),
    });
  });

  it("clears the reports on restore so the next one doesn't re-hide it", async () => {
    await run({ intent: "restore", postId: "p1" }, core);
    expect(db.galleryReport.deleteMany).toHaveBeenCalledWith({ where: { postId: "p1" } });
    expect(db.galleryPost.updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: "p1", hiddenAt: { not: null } },
      data: { hiddenAt: null, hiddenById: null },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_post.restored",
      entityId: "p1",
      actor: { kind: "member", userId: "core1" },
      data: {},
      request: expect.any(Request),
    });
  });

  it("emits no restore for a post that wasn't hidden", async () => {
    db.galleryPost.updateManyAndReturn.mockResolvedValue([]);
    await run({ intent: "restore", postId: "p1" }, core);
    expect(emit).not.toHaveBeenCalled();
  });

  it("rejects an unknown intent", async () => {
    expect(await run({ intent: "pin", postId: "p1" })).toMatchObject({ status: 400 });
  });
});

describe("loadGalleryPost", () => {
  it("gives the closeup the display copy, not the original", async () => {
    s3.isS3Configured.mockReturnValue(true);
    const display = `uploads/gallery/a/${UUID}-display.webp`;
    db.galleryPost.findFirst.mockResolvedValue({ ...rowFor("p1", null, display), comments: [], reports: [] });
    expect((await loadGalleryPost(member, "p1"))?.fullImageUrl).toBe(`https://s3.test/${display}`);
  });

  it("gives the closeup the original when there's no display copy, and keeps the thumbnail for its placeholder", async () => {
    s3.isS3Configured.mockReturnValue(true);
    const thumb = `uploads/gallery/a/${UUID}-thumb.webp`;
    db.galleryPost.findFirst.mockResolvedValue({ ...rowFor("p1", thumb), comments: [], reports: [] });
    const post = await loadGalleryPost(member, "p1");
    expect(post).toMatchObject({
      imageUrl: `https://s3.test/${thumb}`,
      fullImageUrl: `https://s3.test/uploads/gallery/a/${UUID}-x.jpg`,
    });
  });
});

describe("term filter", () => {
  it("leaves the latest term open at the end", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    await loadGalleryPage(member, { by: null, term: { code: "26F", from: summerStart, to: null }, q: "", cursor: null });
    expect(db.galleryPost.findMany.mock.calls[0][0].where.AND).toContainEqual({ feedAt: { gte: summerStart } });
  });
});

describe("loadGalleryFilters", () => {
  const user = (id: string, firstName: string) => ({ id, firstName, lastName: "Lee", photoUrl: null, classYear: null });

  beforeEach(() => {
    db.galleryPost.groupBy.mockResolvedValue([
      { authorId: "a", _count: { _all: 9 } },
      { authorId: "me", _count: { _all: 2 } },
      { authorId: "gone", _count: { _all: 1 } },
    ]);
    db.user.findMany.mockResolvedValue([user("a", "Ann"), user("me", "Ada")]);
    db.$queryRawUnsafe.mockResolvedValue([{ code: "24S", count: 11 }]);
  });

  it("lists posters by count with the viewer first, and the terms with photos", async () => {
    const filters = await loadGalleryFilters(member, { by: null, term: null });
    expect(filters.people.map((p) => [p.id, p.postCount])).toEqual([
      ["me", 2],
      ["a", 9],
    ]);
    expect(filters.terms).toEqual([{ code: "24S", count: 11 }]);
    const group = db.galleryPost.groupBy.mock.calls[0][0];
    expect(group).toMatchObject({ by: ["authorId"], orderBy: { _count: { authorId: "desc" } } });
    expect(group.where.AND).toEqual([visibleTo(member)]);
  });

  it("narrows people to the term, and terms to the person", async () => {
    await loadGalleryFilters(member, { by: "a", term: { code: "24S", from: spring.startDate, to: summerStart } });
    expect(db.galleryPost.groupBy.mock.calls[0][0].where.AND).toEqual([
      visibleTo(member),
      { feedAt: { gte: spring.startDate, lt: summerStart } },
    ]);
    const [sql, ...params] = db.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('LEAD("startDate") OVER (ORDER BY "sortKey")');
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM "GalleryReport"');
    expect(sql).toContain('p."authorId" = $2');
    expect(params).toEqual(["me", "a"]);
  });

  it("counts every post for Core", async () => {
    await loadGalleryFilters(core, { by: null, term: null });
    const [sql, ...params] = db.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain("WHERE TRUE\n");
    expect(params).toEqual([]);
  });
});

describe("person filter", () => {
  it("narrows the feed to one author", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    await loadGalleryPage(member, { by: "u7", q: "", cursor: null });
    expect(db.galleryPost.findMany.mock.calls[0][0].where.AND).toEqual([
      visibleTo(member),
      { authorId: "u7" },
    ]);
  });
});

const ann = { id: "a", firstName: "Ann", lastName: "Lee", photoUrl: null, classYear: 2027 };

describe("searchGalleryPeople", () => {
  it("finds people matching every word who have a post the viewer can see", async () => {
    db.user.findMany.mockResolvedValue([{ ...ann, _count: { galleryPosts: 3 } }]);
    const people = await searchGalleryPeople(member, " ann  le ");
    const args = db.user.findMany.mock.calls[0][0];
    expect(args.where.AND).toEqual([
      { galleryPosts: { some: visibleTo(member) } },
      ...["ann", "le"].map((word) => ({
        OR: [
          { firstName: { contains: word, mode: "insensitive" } },
          { lastName: { contains: word, mode: "insensitive" } },
        ],
      })),
    ]);
    expect(args.take).toBe(5);
    expect(args.select._count).toEqual({ select: { galleryPosts: { where: visibleTo(member) } } });
    expect(people).toEqual([{ id: "a", name: "Ann Lee", classYear: 2027, photoUrl: null, postCount: 3 }]);
  });

  it("skips the query for a blank search", async () => {
    expect(await searchGalleryPeople(member, "   ")).toEqual([]);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});

describe("loadGalleryPerson", () => {
  it("returns the person with their visible post count", async () => {
    db.user.findUnique.mockResolvedValue({ ...ann, _count: { galleryPosts: 18 } });
    expect(await loadGalleryPerson(core, "a")).toMatchObject({ id: "a", name: "Ann Lee", postCount: 18 });
    expect(db.user.findUnique.mock.calls[0][0].select._count).toEqual({
      select: { galleryPosts: { where: visibleTo(core) } },
    });
  });

  it("is null for an unknown id", async () => {
    db.user.findUnique.mockResolvedValue(null);
    expect(await loadGalleryPerson(member, "nope")).toBeNull();
  });
});

describe("galleryDownloadUrl", () => {
  const key = `uploads/gallery/a/${UUID}-IMG_1.jpg`;

  it("signs the original as an attachment named after the caption", async () => {
    s3.isS3Configured.mockReturnValue(true);
    db.galleryPost.findFirst.mockResolvedValue({ imageKey: key, caption: "Demo day" });
    expect(await galleryDownloadUrl(member, "p1")).toBe(`https://s3.test/${key}`);
    expect(s3.getDownloadUrl).toHaveBeenCalledWith(key, { fileName: "gallery-demo-day.jpg" });
    expect(db.galleryPost.findFirst.mock.calls[0][0].where).toEqual({
      AND: [{ id: "p1" }, visibleTo(member)],
    });
  });

  it("is null for a post the viewer can't see", async () => {
    db.galleryPost.findFirst.mockResolvedValue(null);
    expect(await galleryDownloadUrl(member, "p1")).toBeNull();
  });

  it("falls back to the redirect route without S3", async () => {
    db.galleryPost.findFirst.mockResolvedValue({ imageKey: key, caption: null });
    expect(await galleryDownloadUrl(member, "p1")).toBe(
      `/api/upload/raw?key=${encodeURIComponent(key)}`,
    );
  });
});

describe("galleryImageUrl", () => {
  it("passes a full URL through untouched, with or without S3", async () => {
    const url = "https://example.test/photo.jpg";
    s3.isS3Configured.mockReturnValue(false);
    expect(await galleryImageUrl(url)).toBe(url);
    s3.isS3Configured.mockReturnValue(true);
    expect(await galleryImageUrl(url)).toBe(url);
  });

  it("still signs uploads keys when S3 is configured", async () => {
    s3.isS3Configured.mockReturnValue(true);
    expect(await galleryImageUrl("uploads/gallery/x.jpg")).toBe(
      "https://s3.test/uploads/gallery/x.jpg",
    );
  });
});
