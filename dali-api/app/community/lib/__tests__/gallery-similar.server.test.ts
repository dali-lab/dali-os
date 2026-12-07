import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  galleryPost: { findFirst: vi.fn(), findMany: vi.fn() },
  customEmoji: { count: vi.fn(async () => 0), findMany: vi.fn(async () => []) },
  $queryRawUnsafe: vi.fn(),
}));
const embed = vi.hoisted(() => ({
  isImageEmbedConfigured: vi.fn(() => true),
  isTextEmbedConfigured: vi.fn(() => true),
  currentEmbedModel: vi.fn(() => "m@1"),
  galleryVectorMinSim: vi.fn(() => 0.06),
  embedText: vi.fn(),
  TEXT_TIMEOUT_MS: 800,
  TEXT_PAGED_TIMEOUT_MS: 3000,
  vectorLiteral: (v: number[]) => `[${v.join(",")}]`,
}));
const albums = vi.hoisted(() => ({ loadAlbumHeader: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/gallery-embed.server", () => embed);
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: vi.fn(() => false), getDownloadUrl: vi.fn() }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/mentions.server", () => ({}));
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: vi.fn(() => null) }));
vi.mock("~/community/lib/community.server", () => ({ requireCommunityViewer: vi.fn() }));
vi.mock("../gallery-albums.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../gallery-albums.server")>()),
  loadAlbumHeader: albums.loadAlbumHeader,
}));

import { loadGalleryPage, loadSimilarPosts, visibleTo, type GalleryViewer } from "../gallery.server";
import { GALLERY_PAGE_SIZE, GALLERY_SEARCH_CAP } from "../gallery";

const member: GalleryViewer = { id: "me", core: false, name: "Maya Chen" };
const core: GalleryViewer = { id: "core1", core: true, name: "Core Person" };
const T0 = new Date("2026-12-01T10:00:00.000Z");

const tileRow = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  imageKey: `uploads/gallery/a/${id}.jpg`,
  displayKey: null,
  thumbKey: null,
  width: 4,
  height: 3,
  color: "#000000",
  caption: null,
  hiddenAt: null,
  createdAt: T0,
  takenAt: null,
  feedAt: T0,
  album: null,
  authorId: "a",
  author: { id: "a", firstName: "Ann", lastName: "Lee", photoUrl: null, classYear: 2027 },
  reactions: [],
  _count: { comments: 0 },
  ...extra,
});

const near = (id: string, sim: number, vec: number[], authorId = id, albumId: string | null = null) => ({
  id,
  authorId,
  albumId,
  sim,
  vec: `[${vec.join(",")}]`,
});

type FindManyArgs = { where: { AND: Record<string, unknown>[] } };
const has = (args: FindManyArgs, key: string) => args.where.AND.some((c) => key in c);
type IdFilter = { in?: string[]; notIn?: string[]; not?: string };
const clause = (args: FindManyArgs, key: string) => args.where.AND.find((c) => key in c)?.[key] as IdFilter | undefined;

// findMany answers by shape: the album strip, the batch strip, the nearest photos, or the recency fill.
function stubFindMany({
  album = [] as string[],
  batch = [] as ReturnType<typeof tileRow>[],
  visibleNearest = null as string[] | null,
  fill = ["f1", "f2"],
} = {}) {
  db.galleryPost.findMany.mockImplementation(async (args: FindManyArgs & { take?: number }) => {
    if (has(args, "albumId")) return album.map((id) => tileRow(id));
    if (has(args, "createdAt")) return batch;
    const ids = clause(args, "id") as { in?: string[]; notIn?: string[] } | undefined;
    if (ids?.in) return ids.in.filter((id) => !visibleNearest || visibleNearest.includes(id)).map((id) => tileRow(id));
    return fill.map((id) => tileRow(id));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  embed.isImageEmbedConfigured.mockReturnValue(true);
  embed.isTextEmbedConfigured.mockReturnValue(true);
  embed.currentEmbedModel.mockReturnValue("m@1");
  embed.galleryVectorMinSim.mockReturnValue(0.06);
  db.galleryPost.findFirst.mockResolvedValue({ id: "t", authorId: "ada", albumId: null, createdAt: T0 });
  db.$queryRawUnsafe.mockResolvedValue([]);
  albums.loadAlbumHeader.mockResolvedValue(null);
  stubFindMany();
});

describe("loadSimilarPosts", () => {
  it("returns null for a post the viewer can't see", async () => {
    db.galleryPost.findFirst.mockResolvedValue(null);
    expect(await loadSimilarPosts(member, "t")).toBeNull();
    expect(db.galleryPost.findFirst.mock.calls[0][0].where.AND).toContainEqual(visibleTo(member));
  });

  it("limits the nearest query to live photos and the viewer's own for members", async () => {
    await loadSimilarPosts(member, "t");
    const [sql, ...params] = db.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain(`p."hiddenAt" IS NULL OR p."authorId" = $3`);
    expect(sql).toContain(`p."id" <> $1`);
    expect(sql).toContain(`<=>`);
    expect(sql).toContain(`LIMIT 120`);
    expect(params).toEqual(["t", "m@1", "me"]);
  });

  it("adds no visibility filter for Core", async () => {
    await loadSimilarPosts(core, "t");
    const [sql, ...params] = db.$queryRawUnsafe.mock.calls[0];
    expect(sql).not.toContain("hiddenAt");
    expect(params).toEqual(["t", "m@1"]);
  });

  it("never shows a hidden photo the SQL returned but the viewer may not see", async () => {
    db.$queryRawUnsafe.mockResolvedValue([near("ok", 0.9, [1, 0]), near("hidden", 0.8, [0, 1])]);
    stubFindMany({ visibleNearest: ["ok"], fill: [] });
    const result = await loadSimilarPosts(member, "t");
    expect(result!.similar.map((p) => p.id)).toEqual(["ok"]);
    const picked = db.galleryPost.findMany.mock.calls.map((c) => c[0]).find((a) => clause(a, "id")?.in);
    expect(picked.where.AND).toContainEqual(visibleTo(member));
  });

  it("puts nearest photos first, diversified, then fills with the newest up to 40", async () => {
    db.$queryRawUnsafe.mockResolvedValue([near("a", 0.9, [1, 0]), near("dup", 0.89, [1, 0]), near("other", 0.5, [0, 1])]);
    stubFindMany({ fill: ["new1"] });
    const result = await loadSimilarPosts(member, "t");
    expect(result!.matched).toBe(true);
    expect(result!.similar.map((p) => p.id)).toEqual(["a", "other", "dup", "new1"]);
    const fillArgs = db.galleryPost.findMany.mock.calls.map((c) => c[0]).find((a) => clause(a, "id")?.notIn);
    expect(fillArgs.take).toBe(GALLERY_PAGE_SIZE - 3);
    expect(clause(fillArgs, "id")!.notIn).toEqual(expect.arrayContaining(["t", "a", "dup", "other"]));
  });

  it("caps one album at 3 photos in the similar grid", async () => {
    db.$queryRawUnsafe.mockResolvedValue(
      ["a", "b", "c", "d", "e"].map((id, i) => near(id, 0.9 - i * 0.01, [1, 0], id, "gala")),
    );
    stubFindMany({ fill: [] });
    const result = await loadSimilarPosts(member, "t");
    expect(result!.similar.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("falls back to the newest posts when the post has no embedding yet", async () => {
    db.$queryRawUnsafe.mockResolvedValue([]);
    const result = await loadSimilarPosts(member, "t");
    expect(result!.matched).toBe(false);
    expect(result!.similar.map((p) => p.id)).toEqual(["f1", "f2"]);
    const fillArgs = db.galleryPost.findMany.mock.calls[db.galleryPost.findMany.mock.calls.length - 1][0];
    expect(fillArgs.take).toBe(GALLERY_PAGE_SIZE);
  });

  it("falls back, without querying vectors, when embedding is unconfigured", async () => {
    embed.isImageEmbedConfigured.mockReturnValue(false);
    const result = await loadSimilarPosts(member, "t");
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
    expect(result!.matched).toBe(false);
    expect(result!.similar).toHaveLength(2);
  });

  it("falls back when the vector query fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.$queryRawUnsafe.mockRejectedValue(new Error("type vector does not exist"));
    const result = await loadSimilarPosts(member, "t");
    expect(result!.matched).toBe(false);
    expect(result!.similar).toHaveLength(2);
  });

  describe("strip", () => {
    it("shows up to 6 photos from the post's album with the album's details, and leaves them out of the grid", async () => {
      db.galleryPost.findFirst.mockResolvedValue({ id: "t", authorId: "ada", albumId: "gala", createdAt: T0 });
      albums.loadAlbumHeader.mockResolvedValue({ id: "gala", title: "Technigala 26F", count: 117, date: "2026-11-17T00:00:00.000Z" });
      db.$queryRawUnsafe.mockResolvedValue([near("s1", 0.9, [1, 0]), near("x", 0.8, [0, 1])]);
      stubFindMany({ album: ["s1", "s2"], fill: [] });
      const result = await loadSimilarPosts(member, "t");
      expect(result!.strip).toMatchObject({
        kind: "album",
        albumId: "gala",
        title: "Technigala 26F",
        count: 117,
        posts: [{ id: "s1" }, { id: "s2" }],
      });
      expect(result!.similar.map((p) => p.id)).toEqual(["x"]);
      const stripArgs = db.galleryPost.findMany.mock.calls.map((c) => c[0]).find((a) => has(a, "albumId"));
      expect(stripArgs.take).toBe(6);
      expect(stripArgs.where.AND).toContainEqual(visibleTo(member));
      expect(clause(stripArgs, "id")).toEqual({ not: "t" });
    });

    it("uses the same upload set when the post has no album", async () => {
      const mate = tileRow("mate", { createdAt: new Date(T0.getTime() + 1) });
      const late = tileRow("late", { createdAt: new Date(T0.getTime() + 2000) });
      const other = tileRow("other", { author: { id: "sean", firstName: "S", lastName: "H", photoUrl: null, classYear: null } });
      stubFindMany({ batch: [mate, late, other].map((r, i) => ({ ...r, authorId: i === 2 ? "sean" : "ada" })), fill: [] });
      const result = await loadSimilarPosts(member, "t");
      expect(result!.strip).toMatchObject({ kind: "batch", posts: [{ id: "mate" }] });
    });

    it("falls back to the upload set when the album has no other visible photo", async () => {
      db.galleryPost.findFirst.mockResolvedValue({ id: "t", authorId: "ada", albumId: "solo", createdAt: T0 });
      albums.loadAlbumHeader.mockResolvedValue({ id: "solo", title: "Solo", count: 1, date: null });
      stubFindMany({ album: [], batch: [{ ...tileRow("mate"), authorId: "ada" }], fill: [] });
      expect((await loadSimilarPosts(member, "t"))!.strip).toMatchObject({ kind: "batch" });
    });

    it("has no strip for a lone photo", async () => {
      expect((await loadSimilarPosts(member, "t"))!.strip).toBeNull();
    });
  });
});

describe("search with embeddings", () => {
  const query = (over: Partial<Parameters<typeof loadGalleryPage>[1]> = {}) => ({
    by: null,
    q: "group photo",
    cursor: null,
    ...over,
  });
  const textMatches = (ids: string[]) =>
    db.galleryPost.findMany.mockImplementation(async (args: { select: Record<string, unknown>; where: { AND: Record<string, unknown>[] } }) => {
      const wanted = args.where.AND.find((c) => "id" in c && (c.id as { in?: string[] }).in) as { id: { in: string[] } } | undefined;
      if (wanted) return wanted.id.in.map((id) => tileRow(id));
      return ids.map((id) => ({ id }));
    });

  beforeEach(() => {
    embed.embedText.mockResolvedValue({ model: "m@1", vector: [1, 0] });
  });

  it("fuses name and caption matches with photo matches by rank", async () => {
    textMatches(["n1", "both", "n2"]);
    db.$queryRawUnsafe.mockResolvedValue([{ id: "both", sim: 0.3 }, { id: "v1", sim: 0.2 }]);
    const page = await loadGalleryPage(member, query());
    expect(page.posts.map((p) => p.id)).toEqual(["both", "n1", "v1", "n2"]);
    expect(page.total).toBe(4);
    expect(page.nextCursor).toBeNull();
  });

  it("drops photo matches under the similarity cutoff", async () => {
    textMatches([]);
    db.$queryRawUnsafe.mockResolvedValue([{ id: "close", sim: 0.2 }, { id: "far", sim: 0.049 }]);
    const page = await loadGalleryPage(member, query({ q: "giraffe" }));
    expect(page.posts.map((p) => p.id)).toEqual(["close"]);
    embed.galleryVectorMinSim.mockReturnValue(0.5);
    expect((await loadGalleryPage(member, query({ q: "giraffe" }))).posts).toEqual([]);
  });

  it("limits photo matches to what the viewer can see, and not at all for Core", async () => {
    textMatches([]);
    await loadGalleryPage(member, query());
    const [sql, ...params] = db.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain(`p."hiddenAt" IS NULL OR p."authorId" = $3`);
    expect(params).toEqual(["[1,0]", "m@1", "me"]);
    db.$queryRawUnsafe.mockClear();
    await loadGalleryPage(core, query());
    expect(db.$queryRawUnsafe.mock.calls[0][0]).not.toContain("hiddenAt");
  });

  it("never returns a hidden photo the vector search found", async () => {
    textMatches([]);
    db.$queryRawUnsafe.mockResolvedValue([{ id: "hidden", sim: 0.9 }]);
    db.galleryPost.findMany.mockImplementation(async (args: { where: { AND: Record<string, unknown>[] } }) =>
      args.where.AND.some((c) => "id" in c) ? [] : [],
    );
    const page = await loadGalleryPage(member, query());
    expect(page.posts).toEqual([]);
    const fetched = db.galleryPost.findMany.mock.calls.map((c) => c[0]).find((a) => a.select?.caption);
    expect(fetched.where.AND).toContainEqual(visibleTo(member));
  });

  it("scopes photo matches to the album, and applies the person and term to both searches", async () => {
    textMatches([]);
    const from = new Date("2024-03-25T00:00:00Z");
    const to = new Date("2024-06-20T00:00:00Z");
    await loadGalleryPage(member, query({ album: "gala", by: "ada", term: { code: "24S", from, to } }));
    const [sql, ...params] = db.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain(`p."albumId" = $`);
    expect(sql).toContain(`p."authorId" = $`);
    expect(sql).toContain(`p."feedAt" >= $`);
    expect(sql).toContain(`p."feedAt" < $`);
    expect(sql).toContain(`NOT EXISTS (SELECT 1 FROM "GalleryReport"`);
    expect(params).toEqual(expect.arrayContaining(["gala", "ada", "me", from, to]));
    const textWhere = db.galleryPost.findMany.mock.calls[0][0].where.AND;
    expect(textWhere).toEqual(
      expect.arrayContaining([{ albumId: "gala" }, { authorId: "ada" }, { feedAt: { gte: from, lt: to } }]),
    );
  });

  it("uses name and caption results only when the text embed is slow or fails", async () => {
    textMatches(["n1", "n2"]);
    embed.embedText.mockResolvedValue(null);
    const page = await loadGalleryPage(member, query());
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
    expect(page.posts.map((p) => p.id)).toEqual(["n1", "n2"]);
  });

  it("uses name and caption results only when the vector query errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    textMatches(["n1"]);
    db.$queryRawUnsafe.mockRejectedValue(new Error("boom"));
    expect((await loadGalleryPage(member, query())).posts.map((p) => p.id)).toEqual(["n1"]);
  });

  it("ignores vectors from a model other than the current one", async () => {
    textMatches(["n1"]);
    embed.embedText.mockResolvedValue({ model: "old@0", vector: [1, 0] });
    await loadGalleryPage(member, query());
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it("keeps today's search for short queries and when unconfigured", async () => {
    db.galleryPost.findMany.mockResolvedValue([]);
    await loadGalleryPage(member, query({ q: "ada" }));
    expect(embed.embedText).not.toHaveBeenCalled();
    embed.isTextEmbedConfigured.mockReturnValue(false);
    const page = await loadGalleryPage(member, query());
    expect(embed.embedText).not.toHaveBeenCalled();
    expect(page.total).toBeNull();
    expect(db.galleryPost.findMany.mock.calls[1][0].take).toBe(GALLERY_PAGE_SIZE + 1);
  });

  it("waits 800ms for the text embed on the first page and 3s on later pages", async () => {
    textMatches(["n1"]);
    await loadGalleryPage(member, query());
    expect(embed.embedText).toHaveBeenLastCalledWith("group photo", { timeoutMs: 800 });
    await loadGalleryPage(member, query({ cursor: "40" }));
    expect(embed.embedText).toHaveBeenLastCalledWith("group photo", { timeoutMs: 3000 });
  });

  it("pages the fused list by offset and caps it at 120", async () => {
    const ids = Array.from({ length: GALLERY_SEARCH_CAP + 30 }, (_, i) => `p${i}`);
    textMatches(ids);
    embed.embedText.mockResolvedValue(null);
    const first = await loadGalleryPage(member, query());
    expect(first.total).toBe(GALLERY_SEARCH_CAP);
    expect(first.posts).toHaveLength(GALLERY_PAGE_SIZE);
    expect(first.nextCursor).toBe("40");
    const last = await loadGalleryPage(member, query({ cursor: "80" }));
    expect(last.posts.map((p) => p.id)[0]).toBe("p80");
    expect(last.posts).toHaveLength(40);
    expect(last.nextCursor).toBeNull();
  });
});
