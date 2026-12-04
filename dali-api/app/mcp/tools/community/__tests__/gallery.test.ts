import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  galleryPost: { findFirst: vi.fn(), findMany: vi.fn() },
  galleryComment: { findFirst: vi.fn() },
}));
const roles = vi.hoisted(() => ({
  isLabMemberOrAlum: vi.fn(async () => true),
  getUserRoles: vi.fn(async () => ({ isCore: false })),
}));
const s3 = vi.hoisted(() => ({
  isS3Configured: vi.fn(() => true),
  headObject: vi.fn(
    async (_key: string): Promise<{ sizeBytes: number; contentType: string | null } | null> => ({
      sizeBytes: 1,
      contentType: "image/jpeg",
    }),
  ),
  getUploadPost: vi.fn(async (key: string) => ({ url: "https://s3.test", fields: { key } })),
}));
const gallery = vi.hoisted(() => ({
  applyGalleryIntent: vi.fn(
    async (
      _request: Request,
      _viewer: { id: string; core: boolean; name: string },
      _fields: Record<string, string>,
    ): Promise<{ ok: boolean; status?: number; error?: string; created?: number; albumId?: string }> => ({ ok: true }),
  ),
  loadGalleryPage: vi.fn(),
  loadGalleryPost: vi.fn(),
  loadSimilarPosts: vi.fn(),
  galleryDownloadUrl: vi.fn(async () => "https://s3.test/original"),
  visibleTo: vi.fn(() => ({ visible: true })),
}));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/roles", () => roles);
vi.mock("~/lib/s3.server", () => s3);
const albums = vi.hoisted(() => ({ loadAlbumsGrid: vi.fn() }));

vi.mock("~/community/lib/gallery.server", () => gallery);
vi.mock("~/community/lib/gallery-albums.server", () => albums);

import {
  CREATE_GALLERY_UPLOAD_DEF,
  FIND_SIMILAR_GALLERY_POSTS_DEF,
  GET_GALLERY_POST_DEF,
  LIST_GALLERY_ALBUMS_DEF,
  LIST_GALLERY_POSTS_DEF,
  MANAGE_GALLERY_ALBUM_DEF,
  MANAGE_GALLERY_POST_DEF,
  MODERATE_GALLERY_POST_DEF,
  runCreateGalleryUpload,
  runFindSimilarGalleryPosts,
  runGetGalleryPost,
  runListGalleryAlbums,
  runListGalleryPosts,
  runManageGalleryAlbum,
  runManageGalleryPost,
  runModerateGalleryPost,
} from "../gallery";
import { COMMUNITY_TOOLS } from "..";
import { toolAnnotations } from "~/mcp/tool-policy";
import type { McpCtx } from "~/mcp/registry";

const UUID = "0b8f4a52-6a51-4c3e-9d5b-2f1a7c9e8d10";
const ctx: McpCtx = {
  user: {
    id: "me",
    daliEmail: "ada@example.edu",
    dartmouthEmail: null,
    netId: null,
    firstName: "Ada",
    lastName: "Lovelace",
  },
  scopes: ["mcp:read", "mcp:write"],
  request: new Request("http://x/mcp", { method: "POST" }),
};
const viewer = { id: "me", core: false, name: "Ada Lovelace" };

const author = { id: "a", name: "Ann Lee", classYear: 2027, photoUrl: "https://s3.test/face" };
const tile = {
  id: "p1",
  imageUrl: "https://s3.test/thumb",
  width: 4000,
  height: 3000,
  color: "#000000",
  caption: "Demo day",
  hidden: false,
  createdAt: "2026-10-01T00:00:00.000Z",
  takenAt: "2019-03-04T23:22:05.000Z",
  feedAt: "2019-03-04T23:22:05.000Z",
  author,
  reactions: [{ emoji: "🎉", count: 1, mine: false }],
  commentCount: 1,
  mine: false,
  canModerate: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  roles.isLabMemberOrAlum.mockResolvedValue(true);
  roles.getUserRoles.mockResolvedValue({ isCore: false });
  s3.isS3Configured.mockReturnValue(true);
  s3.headObject.mockResolvedValue({ sizeBytes: 1, contentType: "image/jpeg" });
  gallery.applyGalleryIntent.mockResolvedValue({ ok: true });
  db.galleryPost.findFirst.mockResolvedValue({ authorId: "me" });
});

describe("registration", () => {
  it("lists all five tools with read for reads and write for writes", () => {
    expect(COMMUNITY_TOOLS.map((t) => t.def.name)).toEqual([
      "list_gallery_posts",
      "find_similar_gallery_posts",
      "list_gallery_albums",
      "manage_gallery_album",
      "get_gallery_post",
      "create_gallery_upload",
      "manage_gallery_post",
      "moderate_gallery_post",
    ]);
    expect(LIST_GALLERY_POSTS_DEF.requiredScope).toBe("mcp:read");
    expect(GET_GALLERY_POST_DEF.requiredScope).toBe("mcp:read");
    expect(LIST_GALLERY_ALBUMS_DEF.requiredScope).toBe("mcp:read");
    expect(MANAGE_GALLERY_ALBUM_DEF.requiredScope).toBe("mcp:write");
    expect(CREATE_GALLERY_UPLOAD_DEF.requiredScope).toBe("mcp:write");
    expect(MANAGE_GALLERY_POST_DEF.requiredScope).toBe("mcp:write");
    expect(MODERATE_GALLERY_POST_DEF.requiredScope).toBe("mcp:write");
  });
});

describe("access", () => {
  it("refuses people who aren't members or alumni", async () => {
    roles.isLabMemberOrAlum.mockResolvedValue(false);
    await expect(runListGalleryPosts(ctx, {})).rejects.toMatchObject({ status: 403 });
    expect(gallery.loadGalleryPage).not.toHaveBeenCalled();
  });

  it("acts as Core for Core members", async () => {
    roles.getUserRoles.mockResolvedValue({ isCore: true });
    await runModerateGalleryPost(ctx, { action: "hide", postId: "p1" });
    expect(gallery.applyGalleryIntent.mock.calls[0][1]).toEqual({ ...viewer, core: true });
  });
});

describe("find_similar_gallery_posts", () => {
  it("is read-only", () => {
    expect(FIND_SIMILAR_GALLERY_POSTS_DEF.requiredScope).toBe("mcp:read");
    expect(toolAnnotations(FIND_SIMILAR_GALLERY_POSTS_DEF)).toEqual({ readOnlyHint: true });
  });

  it("shapes the strip and similar posts like list_gallery_posts", async () => {
    gallery.loadSimilarPosts.mockResolvedValue({
      matched: true,
      strip: { kind: "album", albumId: "al1", title: "Technigala 26F", count: 3, date: null, posts: [tile] },
      similar: [tile],
    });
    const out = await runFindSimilarGalleryPosts(ctx, { postId: "p9" });
    expect(gallery.loadSimilarPosts).toHaveBeenCalledWith(viewer, "p9");
    expect(out.matched).toBe(true);
    expect(out.strip).toMatchObject({ kind: "album", albumId: "al1", title: "Technigala 26F" });
    expect(out.strip?.posts[0].id).toBe("p1");
    expect(out.posts[0]).not.toHaveProperty("imageKey");
    expect(out.posts[0].id).toBe("p1");
  });

  it("reports a missing or hidden post as not found", async () => {
    gallery.loadSimilarPosts.mockResolvedValue(null);
    await expect(runFindSimilarGalleryPosts(ctx, { postId: "nope" })).rejects.toMatchObject({ status: 404 });
  });

  it("refuses people who aren't members or alumni", async () => {
    roles.isLabMemberOrAlum.mockResolvedValue(false);
    await expect(runFindSimilarGalleryPosts(ctx, { postId: "p1" })).rejects.toMatchObject({ status: 403 });
    expect(gallery.loadSimilarPosts).not.toHaveBeenCalled();
  });
});

describe("list_gallery_posts", () => {
  it("maps the filters onto the web feed's query and drops presentation fields", async () => {
    gallery.loadGalleryPage.mockResolvedValue({ posts: [tile], nextCursor: "p1" });
    const out = await runListGalleryPosts(ctx, { byUserId: "a", query: " demo ", cursor: "c1" });
    expect(gallery.loadGalleryPage).toHaveBeenCalledWith(viewer, {
      by: "a",
      q: "demo",
      cursor: "c1",
    });
    expect(out.nextCursor).toBe("p1");
    expect(out.posts[0]).toEqual({
      id: "p1",
      caption: "Demo day",
      imageUrl: "https://s3.test/thumb",
      width: 4000,
      height: 3000,
      author: { id: "a", name: "Ann Lee", classYear: 2027 },
      reactions: tile.reactions,
      commentCount: 1,
      hidden: false,
      mine: false,
      createdAt: tile.createdAt,
      takenAt: tile.takenAt,
    });
  });

  it("stays unfolded, so a page is 40 posts of the same shape plus their album", async () => {
    const inAlbum = { ...tile, albumId: "al1", albumTitle: "Technigala 26F" };
    gallery.loadGalleryPage.mockResolvedValue({ posts: Array(40).fill(inAlbum), nextCursor: "p40" });
    const out = await runListGalleryPosts(ctx, {});
    expect(gallery.loadGalleryPage.mock.calls[0]).toHaveLength(2);
    expect(out.posts).toHaveLength(40);
    expect(out.posts[0]).toMatchObject({ albumId: "al1", albumTitle: "Technigala 26F" });
  });

  it("defaults to the whole feed", async () => {
    gallery.loadGalleryPage.mockResolvedValue({ posts: [], nextCursor: null });
    await runListGalleryPosts(ctx, {});
    expect(gallery.loadGalleryPage).toHaveBeenCalledWith(viewer, { by: null, q: "", cursor: null });
  });

  it("reads show mine as the caller's own posts, over any byUserId", async () => {
    gallery.loadGalleryPage.mockResolvedValue({ posts: [], nextCursor: null });
    await runListGalleryPosts(ctx, { show: "mine", byUserId: "a" });
    expect(gallery.loadGalleryPage).toHaveBeenCalledWith(viewer, { by: viewer.id, q: "", cursor: null });
  });
});

describe("get_gallery_post", () => {
  const detail = {
    ...tile,
    fullImageUrl: "https://s3.test/display",
    reportCount: 1,
    reportedByMe: false,
    comments: [
      { id: "c1", body: "Nice", createdAt: "2026-10-02T00:00:00.000Z", author, canDelete: false },
    ],
  };

  it("returns the display copy as imageUrl and the original as originalUrl", async () => {
    gallery.loadGalleryPost.mockResolvedValue(detail);
    const out = await runGetGalleryPost(ctx, { postId: "p1" });
    expect(out).toMatchObject({
      imageUrl: "https://s3.test/display",
      originalUrl: "https://s3.test/original",
      comments: [{ id: "c1", body: "Nice", author: { id: "a", name: "Ann Lee", classYear: 2027 } }],
    });
    expect(gallery.galleryDownloadUrl).toHaveBeenCalledWith(viewer, "p1");
  });

  it("shows the report count to Core only", async () => {
    gallery.loadGalleryPost.mockResolvedValue(detail);
    expect(await runGetGalleryPost(ctx, { postId: "p1" })).not.toHaveProperty("reportCount");
    roles.getUserRoles.mockResolvedValue({ isCore: true });
    expect(await runGetGalleryPost(ctx, { postId: "p1" })).toMatchObject({ reportCount: 1 });
  });

  it("is not found when the post is gone or hidden from the caller", async () => {
    gallery.loadGalleryPost.mockResolvedValue(null);
    await expect(runGetGalleryPost(ctx, { postId: "p1" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("create_gallery_upload", () => {
  it("presigns the original under the originals prefix and copies under the gallery prefix", async () => {
    const out = await runCreateGalleryUpload(ctx, {
      original: { fileName: "IMG 0001.JPG", contentType: "image/jpeg" },
      display: { fileName: "display.webp", contentType: "image/webp" },
      thumb: { fileName: "thumb.jpg", contentType: "image/jpeg" },
    });
    expect(out.original.key).toMatch(/^uploads\/gallery-originals\/me\/[0-9a-f-]{36}-IMG_0001\.JPG$/);
    expect(out.display?.key).toMatch(/^uploads\/gallery\/me\/[0-9a-f-]{36}-display\.webp$/);
    expect(out.thumb?.key).toMatch(/^uploads\/gallery\/me\/[0-9a-f-]{36}-thumb\.jpg$/);
    expect(out.original.maxBytes).toBe(50 * 1024 * 1024);
    expect(out.display?.maxBytes).toBe(10 * 1024 * 1024);
    expect(out.original.curl).toContain("file=@/path/to/IMG_0001.JPG");
  });

  it("presigns only the original when no copies are named", async () => {
    const out = await runCreateGalleryUpload(ctx, {
      original: { fileName: "small.png", contentType: "image/png" },
    });
    expect(out).not.toHaveProperty("display");
    expect(out).not.toHaveProperty("thumb");
    expect(s3.getUploadPost).toHaveBeenCalledTimes(1);
  });

  it("refuses files that aren't photos", async () => {
    await expect(
      runCreateGalleryUpload(ctx, { original: { fileName: "deck.pdf", contentType: "application/pdf" } }),
    ).rejects.toMatchObject({ status: 400 });
    expect(s3.getUploadPost).not.toHaveBeenCalled();
  });

  it("says so when storage isn't configured", async () => {
    s3.isS3Configured.mockReturnValue(false);
    await expect(
      runCreateGalleryUpload(ctx, { original: { fileName: "a.jpg", contentType: "image/jpeg" } }),
    ).rejects.toThrow(/not configured/);
  });
});

describe("manage_gallery_post", () => {
  const imageKey = `uploads/gallery-originals/me/${UUID}-a.jpg`;

  it("creates posts through the web's intent with a grey placeholder by default, and returns their ids", async () => {
    gallery.applyGalleryIntent.mockResolvedValue({ ok: true, created: 1 });
    db.galleryPost.findMany.mockResolvedValue([{ id: "new1", imageKey }]);
    const out = await runManageGalleryPost(ctx, {
      action: "create",
      posts: [{ imageKey, width: 4000, height: 3000, caption: "Demo day" }],
    });
    const [request, who, fields] = gallery.applyGalleryIntent.mock.calls[0];
    expect(request).toBe(ctx.request);
    expect(who).toEqual(viewer);
    expect(fields.intent).toBe("create");
    expect(JSON.parse(fields.posts)).toEqual([
      { imageKey, width: 4000, height: 3000, caption: "Demo day", color: "#808080" },
    ]);
    expect(out).toEqual({ ok: true, posts: [{ id: "new1", link: "/community/gallery/new1" }] });
  });

  it("passes the date a photo was taken through to the web's intent", async () => {
    gallery.applyGalleryIntent.mockResolvedValue({ ok: true, created: 1 });
    db.galleryPost.findMany.mockResolvedValue([{ id: "new1", imageKey }]);
    await runManageGalleryPost(ctx, {
      action: "create",
      posts: [{ imageKey, width: 1, height: 1, takenAt: "2019-03-04T18:22:05-05:00" }],
    });
    const [, , fields] = gallery.applyGalleryIntent.mock.calls[0];
    expect(JSON.parse(fields.posts)[0].takenAt).toBe("2019-03-04T18:22:05-05:00");
  });

  it.each(["last spring", "1850-01-01T00:00:00Z", "2999-01-01T00:00:00Z"])(
    "refuses a takenAt of %s with a reason",
    async (takenAt) => {
      await expect(
        runManageGalleryPost(ctx, { action: "create", posts: [{ imageKey, width: 1, height: 1, takenAt }] }),
      ).rejects.toMatchObject({ status: 400, message: expect.stringContaining("takenAt") });
      expect(gallery.applyGalleryIntent).not.toHaveBeenCalled();
    },
  );

  it("refuses to post an original whose upload never happened", async () => {
    s3.headObject.mockResolvedValue(null);
    await expect(
      runManageGalleryPost(ctx, { action: "create", posts: [{ imageKey, width: 1, height: 1 }] }),
    ).rejects.toMatchObject({ status: 404 });
    expect(gallery.applyGalleryIntent).not.toHaveBeenCalled();
  });

  it("passes the web's own refusal through with its status", async () => {
    gallery.applyGalleryIntent.mockResolvedValue({ ok: false, status: 400, error: "Some photos could not be posted." });
    await expect(
      runManageGalleryPost(ctx, { action: "create", posts: [{ imageKey, width: 1, height: 1 }] }),
    ).rejects.toMatchObject({ status: 400, message: "Some photos could not be posted." });
  });

  it("requires each action's fields", async () => {
    await expect(runManageGalleryPost(ctx, { action: "react", postId: "p1" })).rejects.toMatchObject({
      status: 400,
    });
    await expect(runManageGalleryPost(ctx, { action: "create" })).rejects.toMatchObject({ status: 400 });
  });

  it("toggles a reaction and comments on a visible post", async () => {
    await runManageGalleryPost(ctx, { action: "react", postId: "p1", emoji: "🎉" });
    await runManageGalleryPost(ctx, { action: "comment", postId: "p1", body: "Nice @ann" });
    expect(gallery.applyGalleryIntent.mock.calls.map((c) => c[2])).toMatchObject([
      { intent: "react", postId: "p1", emoji: "🎉" },
      { intent: "comment", postId: "p1", body: "Nice @ann" },
    ]);
    expect(db.galleryPost.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ id: "p1" }, { visible: true }] },
      select: { authorId: true },
    });
  });

  it("is not found for a post the caller can't see", async () => {
    db.galleryPost.findFirst.mockResolvedValue(null);
    await expect(runManageGalleryPost(ctx, { action: "report", postId: "p1" })).rejects.toMatchObject({
      status: 404,
    });
    expect(gallery.applyGalleryIntent).not.toHaveBeenCalled();
  });

  it("deletes only the caller's own post", async () => {
    db.galleryPost.findFirst.mockResolvedValue({ authorId: "someone" });
    await expect(runManageGalleryPost(ctx, { action: "delete", postId: "p1" })).rejects.toMatchObject({
      status: 403,
    });
    db.galleryPost.findFirst.mockResolvedValue({ authorId: "me" });
    await expect(runManageGalleryPost(ctx, { action: "delete", postId: "p1" })).resolves.toEqual({ ok: true });
  });

  it("deletes a comment as its author or as Core, under the web's intent name", async () => {
    db.galleryComment.findFirst.mockResolvedValue({ authorId: "someone" });
    await expect(runManageGalleryPost(ctx, { action: "delete_comment", commentId: "c1" })).rejects.toMatchObject({
      status: 403,
    });
    roles.getUserRoles.mockResolvedValue({ isCore: true });
    await runManageGalleryPost(ctx, { action: "delete_comment", commentId: "c1" });
    expect(gallery.applyGalleryIntent.mock.calls[0][2]).toMatchObject({ intent: "delete-comment", commentId: "c1" });
  });

  it("is not found for a missing comment", async () => {
    db.galleryComment.findFirst.mockResolvedValue(null);
    await expect(runManageGalleryPost(ctx, { action: "delete_comment", commentId: "c1" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("no longer routes hide or restore", () => {
    expect(MANAGE_GALLERY_POST_DEF.inputSchema.properties.action.enum).not.toContain("hide");
    expect(MANAGE_GALLERY_POST_DEF.inputSchema.properties.action.enum).not.toContain("restore");
  });
});

describe("moderate_gallery_post", () => {
  it("refuses non-Core callers before touching anything", async () => {
    await expect(runModerateGalleryPost(ctx, { action: "hide", postId: "p1" })).rejects.toMatchObject({ status: 403 });
    expect(gallery.applyGalleryIntent).not.toHaveBeenCalled();
  });

  it.each(["hide", "restore"] as const)("%ss a post for Core", async (action) => {
    roles.getUserRoles.mockResolvedValue({ isCore: true });
    await expect(runModerateGalleryPost(ctx, { action, postId: "p1" })).resolves.toEqual({ ok: true });
    expect(gallery.applyGalleryIntent.mock.calls[0][2]).toEqual({ intent: action, postId: "p1" });
  });

  it("is not found for a post the caller cannot see", async () => {
    roles.getUserRoles.mockResolvedValue({ isCore: true });
    db.galleryPost.findFirst.mockResolvedValue(null);
    await expect(runModerateGalleryPost(ctx, { action: "hide", postId: "p1" })).rejects.toMatchObject({ status: 404 });
  });

  it("requires a postId", async () => {
    roles.getUserRoles.mockResolvedValue({ isCore: true });
    await expect(runModerateGalleryPost(ctx, { action: "hide" } as never)).rejects.toMatchObject({ status: 400 });
  });
});

describe("list_gallery_albums", () => {
  it("pages albums and drops presentation fields", async () => {
    albums.loadAlbumsGrid.mockResolvedValue({
      albums: [{ id: "al1", title: "Technigala 26F", count: 117, date: "2026-11-17T00:00:00.000Z", imageUrl: "u", width: 4, height: 3, color: "#000000" }],
      nextCursor: "24",
    });
    const out = await runListGalleryAlbums(ctx, { cursor: "0" });
    expect(albums.loadAlbumsGrid).toHaveBeenCalledWith(viewer, "0");
    expect(out).toEqual({
      albums: [{ id: "al1", title: "Technigala 26F", count: 117, date: "2026-11-17T00:00:00.000Z", imageUrl: "u" }],
      nextCursor: "24",
    });
  });

  it("refuses people who aren't members or alumni", async () => {
    roles.isLabMemberOrAlum.mockResolvedValue(false);
    await expect(runListGalleryAlbums(ctx, {})).rejects.toMatchObject({ status: 403 });
  });
});

describe("album tool annotations", () => {
  it("marks listing read-only", () => {
    expect(toolAnnotations(LIST_GALLERY_ALBUMS_DEF)).toEqual({ readOnlyHint: true });
  });

  it("keeps the destructive default for managing albums, and notifies no one", () => {
    expect(toolAnnotations(MANAGE_GALLERY_ALBUM_DEF)).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
  });
});

describe("manage_gallery_album", () => {
  const cases: [Parameters<typeof runManageGalleryAlbum>[1], Record<string, string>][] = [
    [{ action: "create", title: "Demo day" }, { intent: "album-create", albumId: "", postId: "", title: "Demo day" }],
    [{ action: "rename", albumId: "al1", title: "New" }, { intent: "album-rename", albumId: "al1", postId: "", title: "New" }],
    [{ action: "set_cover", albumId: "al1", postId: "p1" }, { intent: "album-cover", albumId: "al1", postId: "p1", title: "" }],
    [{ action: "delete", albumId: "al1" }, { intent: "album-delete", albumId: "al1", postId: "", title: "" }],
    [{ action: "add_post", albumId: "al1", postId: "p1" }, { intent: "move-to-album", albumId: "al1", postId: "p1", title: "" }],
    [{ action: "remove_post", albumId: "al1", postId: "p1" }, { intent: "move-to-album", albumId: "", postId: "p1", title: "" }],
  ];

  it.each(cases)("sends %j through the web's intent", async (args, fields) => {
    await expect(runManageGalleryAlbum(ctx, args)).resolves.toEqual({ ok: true });
    expect(gallery.applyGalleryIntent.mock.calls[0][2]).toEqual(fields);
  });

  it("returns the album an intent made", async () => {
    gallery.applyGalleryIntent.mockResolvedValue({ ok: true, albumId: "al9" });
    await expect(runManageGalleryAlbum(ctx, { action: "create", title: "X" })).resolves.toEqual({ ok: true, albumId: "al9" });
  });

  it("requires each action's fields", async () => {
    await expect(runManageGalleryAlbum(ctx, { action: "rename", albumId: "al1" })).rejects.toBeTruthy();
    await expect(runManageGalleryAlbum(ctx, { action: "add_post", postId: "p1" })).rejects.toBeTruthy();
    expect(gallery.applyGalleryIntent).not.toHaveBeenCalled();
  });

  it("passes the web's access refusals through", async () => {
    gallery.applyGalleryIntent.mockResolvedValue({ ok: false, status: 403 });
    await expect(runManageGalleryAlbum(ctx, { action: "delete", albumId: "al1" })).rejects.toMatchObject({ status: 403 });
    gallery.applyGalleryIntent.mockResolvedValue({ ok: false, status: 404 });
    await expect(runManageGalleryAlbum(ctx, { action: "delete", albumId: "al1" })).rejects.toMatchObject({ status: 404 });
  });

  it("refuses people who aren't members or alumni", async () => {
    roles.isLabMemberOrAlum.mockResolvedValue(false);
    await expect(runManageGalleryAlbum(ctx, { action: "create", title: "X" })).rejects.toMatchObject({ status: 403 });
    expect(gallery.applyGalleryIntent).not.toHaveBeenCalled();
  });

  it("puts new posts in an album when manage_gallery_post names one", async () => {
    gallery.applyGalleryIntent.mockResolvedValue({ ok: true, created: 1 });
    db.galleryPost.findMany.mockResolvedValue([]);
    const imageKey = `uploads/gallery-originals/me/${UUID}-a.jpg`;
    await runManageGalleryPost(ctx, { action: "create", albumId: "al1", posts: [{ imageKey, width: 1, height: 1 }] });
    expect(gallery.applyGalleryIntent.mock.calls[0][2].albumId).toBe("al1");
    await runManageGalleryPost(ctx, { action: "react", albumId: "al1", postId: "p1", emoji: "🎉" });
    expect(gallery.applyGalleryIntent.mock.calls[1][2].albumId).toBe("");
  });
});
