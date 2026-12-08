import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const client: Record<string, unknown> = {
    user: { findMany: vi.fn(async () => []) },
    galleryPost: {
      findFirst: vi.fn(),
      findMany: vi.fn(async () => []),
      createManyAndReturn: vi.fn(async ({ data }: { data: unknown[] }) => data.map((_, i) => ({ id: `n${i}` }))),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      delete: vi.fn(),
      groupBy: vi.fn(async () => []),
      aggregate: vi.fn(),
      count: vi.fn(async () => 0),
    },
    galleryAlbum: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(async () => []),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(async () => []),
  };
  client.$transaction = vi.fn(async (fn: unknown) => (typeof fn === "function" ? fn(client) : Promise.all(fn as unknown[])));
  return client as any;
});

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: vi.fn(() => false), getDownloadUrl: vi.fn() }));
vi.mock("~/lib/mentions.server", () => ({
  extractHandlesFromText: vi.fn(() => []),
  resolveHandles: vi.fn(async () => []),
  notifyMentions: vi.fn(),
}));
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: vi.fn(() => null) }));
vi.mock("~/community/lib/community.server", () => ({ requireCommunityViewer: vi.fn() }));

import { emit, emitMany } from "~/lib/events/emit.server";
import { applyGalleryIntent, galleryAction, loadGalleryPage, visibleTo, type GalleryViewer } from "../gallery.server";
import {
  albumZipPosts,
  loadAlbumHeader,
  loadAlbumsGrid,
  loadYearAgo,
  searchAlbums,
} from "../gallery-albums.server";
import { GALLERY_ALBUMS_PAGE_SIZE, GALLERY_PAGE_SIZE, decodeFeedCursor } from "../gallery";

const member: GalleryViewer = { id: "me", core: false, name: "Maya Chen" };
const other: GalleryViewer = { id: "other", core: false, name: "Sam Park" };
const core: GalleryViewer = { id: "core1", core: true, name: "Core Person" };
const UUID = "0b8f4a52-6a51-4c3e-9d5b-2f1a7c9e8d10";
const req = new Request("http://x/community/gallery", { method: "POST" });

const run = (viewer: GalleryViewer, fields: Record<string, string>) => applyGalleryIntent(req, viewer, fields);

beforeEach(() => {
  vi.clearAllMocks();
  db.galleryPost.groupBy.mockReset().mockResolvedValue([]);
  db.galleryPost.findMany.mockReset().mockResolvedValue([]);
  db.galleryAlbum.findMany.mockReset().mockResolvedValue([]);
  db.user.findMany.mockReset().mockResolvedValue([]);
  db.galleryAlbum.findUnique.mockResolvedValue({ id: "al1", createdById: "me", coverPostId: null });
  db.galleryAlbum.findFirst.mockResolvedValue(null);
  db.galleryAlbum.create.mockResolvedValue({ id: "new-album" });
  db.galleryPost.findFirst.mockResolvedValue({ id: "p1", authorId: "me", caption: null, albumId: null });
});

describe("rename, cover and delete access", () => {
  it("lets the creator and Core rename, and nobody else", async () => {
    expect(await run(member, { intent: "album-rename", albumId: "al1", title: " New name " })).toEqual({ ok: true });
    expect(db.galleryAlbum.update).toHaveBeenCalledWith({ where: { id: "al1" }, data: { title: "New name" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_album.updated",
      entityId: "al1",
      actor: { kind: "member", userId: "me" },
      data: { change: "renamed" },
      request: req,
    });
    expect(await run(core, { intent: "album-rename", albumId: "al1", title: "Core name" })).toEqual({ ok: true });
    db.galleryAlbum.update.mockClear();
    expect(await run(other, { intent: "album-rename", albumId: "al1", title: "Nope" })).toMatchObject({ ok: false, status: 403 });
    expect(db.galleryAlbum.update).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it("rejects an empty or 81-character title and an unknown album", async () => {
    expect(await run(member, { intent: "album-rename", albumId: "al1", title: "  " })).toMatchObject({ status: 400 });
    expect(await run(member, { intent: "album-rename", albumId: "al1", title: "a".repeat(81) })).toMatchObject({ status: 400 });
    db.galleryAlbum.findUnique.mockResolvedValue(null);
    expect(await run(member, { intent: "album-rename", albumId: "gone", title: "x" })).toMatchObject({ status: 404 });
  });

  it("deletes only for the creator or Core, and leaves the posts alone", async () => {
    expect(await run(other, { intent: "album-delete", albumId: "al1" })).toMatchObject({ status: 403 });
    expect(db.galleryAlbum.delete).not.toHaveBeenCalled();
    expect(await run(member, { intent: "album-delete", albumId: "al1" })).toEqual({ ok: true });
    expect(await run(core, { intent: "album-delete", albumId: "al1" })).toEqual({ ok: true });
    expect(db.galleryAlbum.delete).toHaveBeenCalledWith({ where: { id: "al1" } });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "gallery_album.deleted", entityId: "al1", data: {} }));
    expect(emit).toHaveBeenCalledTimes(2);
    expect(db.galleryPost.deleteMany).not.toHaveBeenCalled();
    expect(db.galleryPost.delete).not.toHaveBeenCalled();
  });

  it("sets the cover to a visible photo of the album, and 404s otherwise", async () => {
    db.galleryPost.findFirst.mockResolvedValue({ id: "p1" });
    expect(await run(member, { intent: "album-cover", albumId: "al1", postId: "p1" })).toEqual({ ok: true });
    expect(db.galleryPost.findFirst.mock.calls[0][0].where.AND).toEqual([{ id: "p1" }, { albumId: "al1" }, visibleTo(member)]);
    expect(db.galleryAlbum.update).toHaveBeenCalledWith({ where: { id: "al1" }, data: { coverPostId: "p1" } });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "gallery_album.updated", data: { change: "cover" } }));
    db.galleryPost.findFirst.mockResolvedValue(null);
    expect(await run(member, { intent: "album-cover", albumId: "al1", postId: "p2" })).toMatchObject({ status: 404 });
    expect(await run(other, { intent: "album-cover", albumId: "al1", postId: "p1" })).toMatchObject({ status: 403 });
  });

  it("lets anyone create an album and reuses an exact title", async () => {
    expect(await run(other, { intent: "album-create", title: "Demo day" })).toEqual({ ok: true, albumId: "new-album" });
    expect(db.galleryAlbum.create).toHaveBeenCalledWith({ data: { title: "Demo day", createdById: "other" }, select: { id: true } });
    db.galleryAlbum.findFirst.mockResolvedValue({ id: "existing" });
    db.galleryAlbum.create.mockClear();
    expect(await run(other, { intent: "album-create", title: "demo DAY" })).toEqual({ ok: true, albumId: "existing" });
    expect(db.galleryAlbum.create).not.toHaveBeenCalled();
  });
});

describe("move to album", () => {
  it("lets the author add their own post, clearing a cover it held", async () => {
    expect(await run(member, { intent: "move-to-album", postId: "p1", albumId: "al1" })).toEqual({ ok: true });
    expect(db.galleryAlbum.updateMany).toHaveBeenCalledWith({ where: { coverPostId: "p1" }, data: { coverPostId: null } });
    expect(db.galleryPost.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { albumId: "al1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_post.album_changed",
      entityId: "p1",
      actor: { kind: "member", userId: "me" },
      data: { fromAlbumId: null, toAlbumId: "al1" },
      request: req,
    });
  });

  it("emits no change when the post is already in that album", async () => {
    db.galleryPost.findFirst.mockResolvedValue({ id: "p1", authorId: "me", caption: null, albumId: "al1" });
    await run(member, { intent: "move-to-album", postId: "p1", albumId: "al1" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("creates the album when the author types a new name", async () => {
    await run(member, { intent: "move-to-album", postId: "p1", albumTitle: "Brand new" });
    expect(db.galleryAlbum.create).toHaveBeenCalled();
    expect(db.galleryPost.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { albumId: "new-album" } });
  });

  it("refuses a non-author adding someone else's post, even as Core", async () => {
    for (const viewer of [other, core]) {
      expect(await run(viewer, { intent: "move-to-album", postId: "p1", albumId: "al1" })).toMatchObject({ ok: false, status: 403 });
    }
    expect(db.galleryPost.update).not.toHaveBeenCalled();
  });

  it("404s for an unknown album or an invisible post", async () => {
    db.galleryAlbum.findUnique.mockResolvedValue(null);
    expect(await run(member, { intent: "move-to-album", postId: "p1", albumId: "gone" })).toMatchObject({ status: 404 });
    db.galleryPost.findFirst.mockResolvedValue(null);
    expect(await run(member, { intent: "move-to-album", postId: "p9", albumId: "al1" })).toMatchObject({ status: 404 });
  });

  describe("removing", () => {
    beforeEach(() => {
      db.galleryPost.findFirst.mockResolvedValue({ id: "p1", authorId: "author", caption: null, albumId: "al1" });
      db.galleryAlbum.findUnique.mockResolvedValue({ createdById: "creator" });
    });

    it("lets the author, the album's creator and Core remove", async () => {
      for (const viewer of [{ ...member, id: "author" }, { ...member, id: "creator" }, core]) {
        db.galleryPost.update.mockClear();
        expect(await run(viewer, { intent: "move-to-album", postId: "p1" })).toEqual({ ok: true });
        expect(db.galleryPost.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { albumId: null } });
      }
    });

    it("refuses anyone else", async () => {
      expect(await run(other, { intent: "move-to-album", postId: "p1" })).toMatchObject({ status: 403 });
      expect(db.galleryPost.update).not.toHaveBeenCalled();
    });
  });
});

describe("create with an album", () => {
  const photo = {
    imageKey: `uploads/gallery/me/${UUID}-a.jpg`,
    width: 10,
    height: 20,
    color: "#112233",
    caption: "x",
  };
  const posts = JSON.stringify([photo, photo]);

  it("writes plain posts and emits one event per post when no album is named", async () => {
    await run(member, { intent: "create", posts, albumTitle: "  " });
    expect(db.galleryPost.createManyAndReturn.mock.calls[0][0].data[0]).not.toHaveProperty("albumId");
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(db, [
      { type: "gallery_post.created", entityId: "n0", actor: { kind: "member", userId: "me" }, data: { albumId: null }, request: req },
      { type: "gallery_post.created", entityId: "n1", actor: { kind: "member", userId: "me" }, data: { albumId: null }, request: req },
    ]);
  });

  it("emits the album and its posts together", async () => {
    await run(member, { intent: "create", posts, albumTitle: "Demo day" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "gallery_album.created",
      entityId: "new-album",
      actor: { kind: "member", userId: "me" },
      data: {},
      request: req,
    });
    expect(vi.mocked(emitMany).mock.calls[0][1].map((e: { data: unknown }) => e.data)).toEqual([{ albumId: "new-album" }, { albumId: "new-album" }]);
  });

  it("emits no album event when the title matches an existing album", async () => {
    db.galleryAlbum.findFirst.mockResolvedValue({ id: "existing" });
    await run(member, { intent: "create", posts, albumTitle: "demo day" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the post insert fails", async () => {
    db.galleryPost.createManyAndReturn.mockRejectedValueOnce(new Error("db down"));
    await expect(run(member, { intent: "create", posts })).rejects.toThrow("db down");
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("creates the album and the posts in one transaction", async () => {
    const res = await run(member, { intent: "create", posts, albumTitle: "Demo day" });
    expect(res).toEqual({ ok: true, created: 2, albumId: "new-album" });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.galleryAlbum.create).toHaveBeenCalledWith({ data: { title: "Demo day", createdById: "me" }, select: { id: true } });
    expect(db.galleryPost.createManyAndReturn.mock.calls[0][0].data.map((r: { albumId: string }) => r.albumId)).toEqual(["new-album", "new-album"]);
  });

  it("reuses an album whose title matches exactly, ignoring case", async () => {
    db.galleryAlbum.findFirst.mockResolvedValue({ id: "existing" });
    await run(member, { intent: "create", posts, albumTitle: "DEMO day" });
    expect(db.galleryAlbum.findFirst.mock.calls[0][0].where).toEqual({ title: { equals: "DEMO day", mode: "insensitive" } });
    expect(db.galleryAlbum.create).not.toHaveBeenCalled();
    expect(db.galleryPost.createManyAndReturn.mock.calls[0][0].data[0].albumId).toBe("existing");
  });

  it("serializes two people typing the same new name", async () => {
    await run(member, { intent: "create", posts, albumTitle: "Demo Day" });
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.$executeRaw.mock.calls[0].flat().join(" ")).toContain("pg_advisory_xact_lock");
  });

  it("puts posts in an existing album by id and 404s when it is gone", async () => {
    await run(member, { intent: "create", posts, albumId: "al1" });
    expect(db.galleryPost.createManyAndReturn.mock.calls[0][0].data[0].albumId).toBe("al1");
    db.galleryAlbum.findUnique.mockResolvedValue(null);
    db.galleryPost.createManyAndReturn.mockClear();
    expect(await run(member, { intent: "create", posts, albumId: "gone" })).toMatchObject({ ok: false, status: 404 });
    expect(db.galleryPost.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("writes nothing for an invalid title", async () => {
    expect(await run(member, { intent: "create", posts, albumTitle: "a".repeat(81) })).toMatchObject({ status: 400 });
    expect(db.galleryAlbum.create).not.toHaveBeenCalled();
    expect(db.galleryPost.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("lets a failed post write reject the transaction that created the album", async () => {
    db.galleryPost.createManyAndReturn.mockRejectedValueOnce(new Error("db down"));
    await expect(run(member, { intent: "create", posts, albumTitle: "Demo day" })).rejects.toThrow("db down");
    const inTransaction = db.$transaction.mock.calls[0][0];
    expect(typeof inTransaction).toBe("function");
  });
});

describe("loadGalleryPage fold", () => {
  const key = `uploads/gallery/a/${UUID}-x.jpg`;
  const postRow = (id: string, feedAt: string, albumId: string | null = null) => ({
    id,
    imageKey: key,
    displayKey: null,
    thumbKey: null,
    width: 4,
    height: 3,
    color: "#000000",
    caption: null,
    hiddenAt: null,
    createdAt: new Date(feedAt),
    takenAt: null,
    feedAt: new Date(feedAt),
    album: albumId ? { id: albumId, title: "Small" } : null,
    author: { id: "a", firstName: "Ann", lastName: "Lee", photoUrl: null, classYear: 2027 },
    reactions: [],
    _count: { comments: 0 },
  });
  const query = { by: null, q: "", cursor: null };

  it("without fold makes no album queries and returns post tiles with their album", async () => {
    db.galleryPost.findMany.mockResolvedValue([postRow("p1", "2026-10-01T00:00:00Z", "small")]);
    const page = await loadGalleryPage(member, query);
    expect(db.galleryPost.groupBy).not.toHaveBeenCalled();
    expect(page.tiles).toEqual(page.posts);
    expect(page.posts[0]).toMatchObject({ kind: "post", albumId: "small", albumTitle: "Small" });
  });

  it("orders an album page oldest first and filters to the album", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    await loadGalleryPage(member, { ...query, album: "al1" });
    const args = db.galleryPost.findMany.mock.calls[0][0];
    expect(args.orderBy).toEqual([{ feedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }]);
    expect(args.where.AND).toContainEqual({ albumId: "al1" });
  });

  it("folds an album of 7 visible posts into one tile and not one of 6", async () => {
    db.galleryPost.groupBy.mockImplementation(async (args: { by: string[] }) =>
      args.by.length === 2
        ? [{ albumId: "big", authorId: "a", _count: { _all: 7 } }]
        : [
            { albumId: "big", _count: { _all: 7 }, _max: {} },
            { albumId: "small", _count: { _all: 6 }, _max: {} },
          ],
    );
    db.galleryAlbum.findMany.mockResolvedValue([{ id: "big", title: "Technigala 26F", coverPostId: null }]);
    db.user.findMany.mockResolvedValue([{ id: "a", firstName: "Ann", lastName: "Lee" }]);
    const coverRow = { id: "c1", albumId: "big", imageKey: key, displayKey: null, thumbKey: null, width: 4, height: 3, color: "#111111" };
    db.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) =>
      strings.join("").includes('"imageKey"')
        ? [coverRow]
        : [{ id: "newest", albumId: "big", feedAt: new Date("2026-11-17T12:00:00Z"), createdAt: new Date("2026-11-17T12:00:00Z") }],
    );
    db.galleryPost.findMany.mockResolvedValue([postRow("p-new", "2026-11-18T00:00:00Z"), postRow("p-small", "2026-11-16T00:00:00Z", "small")]);
    const page = await loadGalleryPage(member, query, { fold: true });
    const feed = db.galleryPost.findMany.mock.calls[0][0];
    expect(feed.where.AND).toContainEqual({ OR: [{ albumId: null }, { albumId: { notIn: ["big"] } }] });
    expect(page.tiles.map((t) => [t.kind, t.id])).toEqual([["post", "p-new"], ["album", "newest"], ["post", "p-small"]]);
    expect(page.tiles[1]).toMatchObject({ albumId: "big", title: "Technigala 26F", count: 7, width: 4, height: 3, contributorCount: 1 });
    expect(page.posts.map((p) => p.id)).toEqual(["p-new", "p-small"]);
    expect(page.nextCursor).toBeNull();
  });

  it("filters the post query by the viewer's visibility when counting for the fold", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    await loadGalleryPage(member, query, { fold: true });
    expect(db.galleryPost.groupBy.mock.calls[0][0].where.AND[0]).toEqual(visibleTo(member));
  });

  it("pages folded results with an opaque cursor and resumes below it", async () => {
    const rows = Array.from({ length: GALLERY_PAGE_SIZE + 1 }, (_, i) =>
      postRow(`p${String(100 - i).padStart(3, "0")}`, new Date(Date.UTC(2026, 10, 30) - i * 60_000).toISOString()),
    );
    db.galleryPost.findMany.mockResolvedValue(rows);
    const first = await loadGalleryPage(member, query, { fold: true });
    expect(first.tiles).toHaveLength(GALLERY_PAGE_SIZE);
    const decoded = decodeFeedCursor(first.nextCursor!)!;
    expect(decoded.id).toBe(first.tiles[GALLERY_PAGE_SIZE - 1].id);
    db.galleryPost.findMany.mockClear();
    await loadGalleryPage(member, { ...query, cursor: first.nextCursor }, { fold: true });
    const where = db.galleryPost.findMany.mock.calls[0][0].where.AND;
    expect(where).toContainEqual({
      OR: [
        { feedAt: { lt: new Date(decoded.feedAt) } },
        { feedAt: new Date(decoded.feedAt), createdAt: { lt: new Date(decoded.createdAt) } },
        { feedAt: new Date(decoded.feedAt), createdAt: new Date(decoded.createdAt), id: { lt: decoded.id } },
      ],
    });
    expect(db.galleryPost.findMany.mock.calls[0][0]).not.toHaveProperty("cursor");
  });

  it("doesn't fold a filtered view even when asked", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    const term = { code: "24S", from: new Date("2024-03-25T00:00:00Z"), to: null };
    for (const filter of [{ by: "u1" }, { term }, { q: "demo" }, { album: "al1" }]) {
      await loadGalleryPage(member, { ...query, ...filter }, { fold: true });
    }
    expect(db.galleryPost.groupBy).not.toHaveBeenCalled();
  });
});

describe("album queries", () => {
  it("searches titles case-insensitively, 8 at a time, counting what the viewer can see", async () => {
    db.galleryAlbum.findMany.mockResolvedValue([{ id: "al1", title: "Technigala 26F", _count: { posts: 117 } }]);
    expect(await searchAlbums(member, " techni ")).toEqual([{ id: "al1", title: "Technigala 26F", count: 117 }]);
    const args = db.galleryAlbum.findMany.mock.calls[0][0];
    expect(args.where.title).toEqual({ contains: "techni", mode: "insensitive" });
    expect(args.take).toBe(8);
    expect(args.select._count.select.posts.where).toEqual(visibleTo(member));
  });

  it("only lists albums with a post the viewer can see, plus the ones they made", async () => {
    await searchAlbums(member, "");
    expect(db.galleryAlbum.findMany.mock.calls[0][0].where).toEqual({
      OR: [{ posts: { some: visibleTo(member) } }, { createdById: "me" }],
    });
  });

  it("zips only the posts the viewer can see, oldest first", async () => {
    db.galleryAlbum.findUnique.mockResolvedValue({ id: "al1", title: "T" });
    await albumZipPosts(member, "al1");
    const args = db.galleryPost.findMany.mock.calls[0][0];
    expect(args.where.AND).toEqual([{ albumId: "al1" }, visibleTo(member)]);
    expect(args.orderBy[0]).toEqual({ feedAt: "asc" });
    db.galleryAlbum.findUnique.mockResolvedValue(null);
    expect(await albumZipPosts(member, "gone")).toBeNull();
  });

  it("gives Core the hidden count and members none", async () => {
    db.galleryAlbum.findUnique.mockResolvedValue({ id: "al1", title: "T", coverPostId: null, createdById: "me" });
    db.galleryPost.aggregate.mockResolvedValue({ _count: { _all: 115 }, _min: { feedAt: new Date("2026-11-17T12:00:00Z") } });
    db.galleryPost.count.mockResolvedValue(2);
    expect(await loadAlbumHeader(core, "al1")).toMatchObject({ count: 115, hiddenCount: 2, canManage: true });
    db.galleryPost.count.mockClear();
    expect(await loadAlbumHeader(other, "al1")).toMatchObject({ hiddenCount: 0, canManage: false });
    expect(db.galleryPost.count).not.toHaveBeenCalled();
    db.galleryAlbum.findUnique.mockResolvedValue(null);
    expect(await loadAlbumHeader(member, "gone")).toBeNull();
  });

  it("pages the albums grid 24 at a time from one aggregate query", async () => {
    const groups = Array.from({ length: GALLERY_ALBUMS_PAGE_SIZE + 1 }, (_, i) => ({
      albumId: `al${i}`,
      _count: { _all: 8 },
      _min: { feedAt: new Date(Date.UTC(2026, 10, 30 - i)) },
    }));
    db.galleryPost.groupBy.mockResolvedValue(groups);
    db.galleryAlbum.findMany.mockResolvedValue(groups.map((g) => ({ id: g.albumId, title: g.albumId, coverPostId: null })));
    const page = await loadAlbumsGrid(member, null);
    expect(page.albums).toHaveLength(24);
    expect(page.nextCursor).toBe("24");
    expect(db.galleryPost.groupBy).toHaveBeenCalledTimes(1);
    expect(db.galleryPost.groupBy.mock.calls[0][0]).toMatchObject({ take: 25, skip: 0, orderBy: [{ _min: { feedAt: "desc" } }, { albumId: "desc" }] });
    await loadAlbumsGrid(member, "24");
    expect(db.galleryPost.groupBy.mock.calls[1][0].skip).toBe(24);
  });

  it("finds the past-years album and its first six photos", async () => {
    db.galleryPost.groupBy.mockResolvedValue([
      { albumId: "old", _count: { _all: 30 }, _min: { feedAt: new Date("2024-12-03T15:00:00Z") } },
      { albumId: "now", _count: { _all: 50 }, _min: { feedAt: new Date("2026-12-01T15:00:00Z") } },
    ]);
    db.galleryAlbum.findUnique.mockResolvedValue({ title: "Holiday party" });
    db.galleryPost.findMany.mockResolvedValue([
      { id: "p1", imageKey: "k", displayKey: null, thumbKey: null, width: 4, height: 3, color: "#000000" },
    ]);
    const strip = await loadYearAgo(member, new Date("2026-12-02T15:00:00Z"));
    expect(strip).toMatchObject({ year: 2024, albumId: "old", title: "Holiday party", count: 30 });
    expect(strip?.photos).toHaveLength(1);
    expect(db.galleryPost.findMany.mock.calls[0][0].take).toBe(6);
    db.galleryPost.groupBy.mockResolvedValue([]);
    expect(await loadYearAgo(member, new Date("2026-12-02T15:00:00Z"))).toBeNull();
  });
});

describe("album delete response", () => {
  const form = (fields: Record<string, string>) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    return new Request("http://x/community/gallery", { method: "POST", body });
  };

  it("redirects to the albums view so the page isn't reloaded on a deleted album", async () => {
    const res = (await galleryAction(form({ intent: "album-delete", albumId: "al1" }), member)) as Response;
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/community/gallery?view=albums");
  });

  it("answers a refused delete with the error and no redirect", async () => {
    const res = (await galleryAction(form({ intent: "album-delete", albumId: "al1" }), other)) as { init: { status: number } };
    expect(res.init.status).toBe(403);
  });

  it("doesn't redirect other album writes", async () => {
    expect(await galleryAction(form({ intent: "album-rename", albumId: "al1", title: "New" }), member)).toEqual({ ok: true });
  });
});

describe("tile fields", () => {
  const row = (albumCreatorId: string, authorId = "someone") => ({
    id: "p1",
    imageKey: `uploads/gallery/a/${UUID}-x.jpg`,
    displayKey: `uploads/gallery/a/${UUID}-d.jpg`,
    thumbKey: null,
    width: 4,
    height: 3,
    color: "#000000",
    caption: null,
    hiddenAt: null,
    createdAt: new Date("2026-11-01T00:00:00Z"),
    takenAt: null,
    feedAt: new Date("2026-11-01T00:00:00Z"),
    album: { id: "al1", title: "T", createdById: albumCreatorId },
    author: { id: authorId, firstName: "Ann", lastName: "Lee", photoUrl: null, classYear: 2027 },
    reactions: [],
    _count: { comments: 0 },
  });
  const query = { by: null, q: "", cursor: null };

  it("presigns the display copy only for an album page", async () => {
    db.galleryPost.findMany.mockResolvedValue([row("x")]);
    expect((await loadGalleryPage(member, query)).posts[0].displayUrl).toBeNull();
    expect((await loadGalleryPage(member, { ...query, album: "al1" })).posts[0].displayUrl).toContain("-d.jpg");
  });

  it("lets the poster, Core and the album's creator remove a post from its album, and nobody else", async () => {
    const can = async (viewer: GalleryViewer, r: ReturnType<typeof row>) => {
      db.galleryPost.findMany.mockResolvedValue([r]);
      return (await loadGalleryPage(viewer, query)).posts[0].canRemoveFromAlbum;
    };
    expect(await can(member, row("x", "me"))).toBe(true);
    expect(await can(core, row("x"))).toBe(true);
    expect(await can(member, row("me"))).toBe(true);
    expect(await can(other, row("me"))).toBe(false);
    db.galleryPost.findMany.mockResolvedValue([{ ...row("me"), album: null }]);
    expect((await loadGalleryPage(member, query)).posts[0].canRemoveFromAlbum).toBe(false);
  });
});
