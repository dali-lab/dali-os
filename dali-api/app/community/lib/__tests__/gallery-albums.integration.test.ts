import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: () => false, getDownloadUrl: vi.fn() }));
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: vi.fn(() => null) }));
vi.mock("~/community/lib/community.server", () => ({ requireCommunityViewer: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { makeUser } from "../../../../integration/factories-misc";
import { applyGalleryIntent, galleryTermWindow, loadGalleryFilters, loadGalleryPage, type GalleryViewer } from "../gallery.server";
import { loadAlbumHeader, loadAlbumsGrid, searchAlbums } from "../gallery-albums.server";
import { applyBackfillPlan, planFromDb } from "../gallery-backfill.server";

const UUID = "0b8f4a52-6a51-4c3e-9d5b-2f1a7c9e8d10";
const request = new Request("http://x/community/gallery", { method: "POST" });
const query = { by: null, q: "", cursor: null };

async function viewerFor(userId: string, core = false): Promise<GalleryViewer> {
  return { id: userId, core, name: "Viewer" };
}

let n = 0;
async function makePost(
  authorId: string,
  over: { albumId?: string | null; hiddenAt?: Date | null; imageKey?: string; caption?: string | null; feedAt?: Date } = {},
) {
  n += 1;
  const at = over.feedAt ?? new Date(Date.UTC(2026, 10, 17, 12, 0, n));
  return prisma.galleryPost.create({
    data: {
      authorId,
      imageKey: over.imageKey ?? `uploads/gallery/${authorId}/${UUID}-${n}.jpg`,
      width: 400,
      height: 300,
      color: "#808080",
      caption: over.caption ?? null,
      albumId: over.albumId ?? null,
      hiddenAt: over.hiddenAt ?? null,
      feedAt: at,
      createdAt: at,
    },
  });
}

describe("album folding by what the viewer can see", () => {
  it("folds at 7 visible posts: 7 for Core is 6 for a member when one is hidden", async () => {
    const uploader = await makeUser();
    const member = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Big", createdById: uploader.id } });
    for (let i = 0; i < 6; i++) await makePost(uploader.id, { albumId: album.id });
    await makePost(uploader.id, { albumId: album.id, hiddenAt: new Date() });

    const forCore = await loadGalleryPage(await viewerFor(member.id, true), query, { fold: true });
    expect(forCore.tiles.filter((t) => t.kind === "album")).toHaveLength(1);
    expect(forCore.posts).toHaveLength(0);

    const forMember = await loadGalleryPage(await viewerFor(member.id), query, { fold: true });
    expect(forMember.tiles.filter((t) => t.kind === "album")).toHaveLength(0);
    expect(forMember.posts).toHaveLength(6);
  });

  it("shows the author their own hidden post, which counts toward the fold for them", async () => {
    const author = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Mine", createdById: author.id } });
    for (let i = 0; i < 6; i++) await makePost(author.id, { albumId: album.id });
    await makePost(author.id, { albumId: album.id, hiddenAt: new Date() });
    const page = await loadGalleryPage(await viewerFor(author.id), query, { fold: true });
    expect(page.tiles.filter((t) => t.kind === "album")).toHaveLength(1);
  });

  it("pages folded tiles without skipping or repeating a same-second batch", async () => {
    const user = await makeUser();
    const taken = new Date("2026-11-17T12:00:00Z");
    const album = await prisma.galleryAlbum.create({ data: { title: "Batch", createdById: user.id } });
    for (let i = 0; i < 7; i++) await makePost(user.id, { albumId: album.id, feedAt: taken });
    const posts: string[] = [];
    for (let i = 0; i < 45; i++) {
      const at = new Date(Date.UTC(2026, 9, 1, 0, 0, i));
      posts.push((await makePost(user.id, { feedAt: at })).id);
    }
    const viewer = await viewerFor(user.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 5; guard++) {
      const page: Awaited<ReturnType<typeof loadGalleryPage>> = await loadGalleryPage(viewer, { ...query, cursor }, { fold: true });
      seen.push(...page.tiles.map((t) => (t.kind === "album" ? `album:${t.albumId}` : t.id)));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(46);
    expect(seen[0]).toBe(`album:${album.id}`);
  });
});

describe("hidden posts and album covers", () => {
  it("never shows a hidden post as the cover or counts its author as a contributor for a member", async () => {
    const uploader = await makeUser({ firstName: "Visible" });
    const hider = await makeUser({ firstName: "Hidden" });
    const member = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Cover", createdById: uploader.id } });
    const hidden = await makePost(hider.id, {
      albumId: album.id,
      hiddenAt: new Date(),
      imageKey: "uploads/gallery/x/hidden-photo.jpg",
      feedAt: new Date("2026-11-01T00:00:00Z"),
    });
    await makePost(uploader.id, { albumId: album.id, imageKey: "uploads/gallery/x/visible-photo.jpg" });
    await prisma.galleryAlbum.update({ where: { id: album.id }, data: { coverPostId: hidden.id } });

    const forMember = await loadAlbumsGrid(await viewerFor(member.id), null);
    expect(forMember.albums).toHaveLength(1);
    expect(forMember.albums[0].count).toBe(1);
    expect(forMember.albums[0].imageUrl).toContain("visible-photo");
    const header = await loadAlbumHeader(await viewerFor(member.id), album.id);
    expect(header).toMatchObject({ count: 1, hiddenCount: 0, contributorCount: 1 });
    expect(header?.contributors.map((c) => c.id)).toEqual([uploader.id]);

    const forCore = await loadAlbumsGrid(await viewerFor(member.id, true), null);
    expect(forCore.albums[0].count).toBe(2);
    expect(forCore.albums[0].imageUrl).toContain("hidden-photo");
    expect(await loadAlbumHeader(await viewerFor(member.id, true), album.id)).toMatchObject({ count: 2, hiddenCount: 1, contributorCount: 2 });
  });

  it("leaves an album with only hidden posts out of the grid for a member", async () => {
    const user = await makeUser();
    const member = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Gone", createdById: user.id } });
    await makePost(user.id, { albumId: album.id, hiddenAt: new Date() });
    expect((await loadAlbumsGrid(await viewerFor(member.id), null)).albums).toEqual([]);
  });
});

describe("album title search", () => {
  it("hides an album with no visible post from everyone but its creator", async () => {
    const creator = await makeUser();
    const member = await makeUser();
    const hiddenOnly = await prisma.galleryAlbum.create({ data: { title: "Secret plan", createdById: creator.id } });
    await makePost(creator.id, { albumId: hiddenOnly.id, hiddenAt: new Date() });
    await prisma.galleryAlbum.create({ data: { title: "Secret empty", createdById: creator.id } });
    const shown = await prisma.galleryAlbum.create({ data: { title: "Secret party", createdById: creator.id } });
    await makePost(creator.id, { albumId: shown.id });

    expect((await searchAlbums(await viewerFor(member.id), "secret")).map((a) => a.title)).toEqual(["Secret party"]);
    const own = await searchAlbums(await viewerFor(creator.id), "secret");
    expect(own.map((a) => a.title).sort()).toEqual(["Secret empty", "Secret party", "Secret plan"]);
  });
});

describe("create with an album", () => {
  const photo = (userId: string) => ({
    imageKey: `uploads/gallery/${userId}/${UUID}-a.jpg`,
    width: 10,
    height: 20,
    color: "#112233",
    caption: "x",
  });

  it("makes the album and the posts together", async () => {
    const user = await makeUser();
    const res = await applyGalleryIntent(request, await viewerFor(user.id), {
      intent: "create",
      albumTitle: "Demo day",
      posts: JSON.stringify([photo(user.id), photo(user.id)]),
    });
    expect(res).toMatchObject({ ok: true, created: 2 });
    const album = await prisma.galleryAlbum.findFirstOrThrow({ include: { posts: true } });
    expect(album).toMatchObject({ title: "Demo day", createdById: user.id });
    expect(album.posts).toHaveLength(2);
  });

  it("rolls back the album when a post write fails", async () => {
    const user = await makeUser();
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION gallery_test_fail() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'post write failed'; END; $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER gallery_test_fail BEFORE INSERT ON "GalleryPost" FOR EACH ROW EXECUTE FUNCTION gallery_test_fail()`,
    );
    try {
      await expect(
        applyGalleryIntent(request, await viewerFor(user.id), {
          intent: "create",
          albumTitle: "Should not exist",
          posts: JSON.stringify([photo(user.id)]),
        }),
      ).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER gallery_test_fail ON "GalleryPost"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION gallery_test_fail()`);
    }
    expect(await prisma.galleryAlbum.count()).toBe(0);
    expect(await prisma.galleryPost.count()).toBe(0);
  });

  it("puts two people typing the same new name into one album", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    const results = await Promise.all(
      [a, b].map(async (u, i) =>
        applyGalleryIntent(request, await viewerFor(u.id), {
          intent: "create",
          albumTitle: i === 0 ? "Hackathon" : "hackathon",
          posts: JSON.stringify([photo(u.id)]),
        }),
      ),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await prisma.galleryAlbum.count()).toBe(1);
    expect(await prisma.galleryPost.count({ where: { albumId: { not: null } } })).toBe(2);
  });
});

describe("album foreign keys", () => {
  it("clears the cover when the cover photo is deleted and keeps the album", async () => {
    const user = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Cover", createdById: user.id } });
    const cover = await makePost(user.id, { albumId: album.id });
    const other = await makePost(user.id, { albumId: album.id });
    await prisma.galleryAlbum.update({ where: { id: album.id }, data: { coverPostId: cover.id } });
    await prisma.galleryPost.delete({ where: { id: cover.id } });
    const after = await prisma.galleryAlbum.findUniqueOrThrow({ where: { id: album.id } });
    expect(after.coverPostId).toBeNull();
    expect((await loadAlbumsGrid(await viewerFor(user.id), null)).albums[0].count).toBe(1);
    expect(other.id).toBeTruthy();
  });

  it("keeps the photos when an album is deleted", async () => {
    const user = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Temp", createdById: user.id } });
    const post = await makePost(user.id, { albumId: album.id });
    expect(await applyGalleryIntent(request, await viewerFor(user.id), { intent: "album-delete", albumId: album.id })).toEqual({ ok: true });
    expect(await prisma.galleryPost.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({ albumId: null });
  });

  it("keeps the album when its creator is deleted", async () => {
    const user = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Orphan", createdById: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    expect((await prisma.galleryAlbum.findUniqueOrThrow({ where: { id: album.id } })).createdById).toBeNull();
  });
});

describe("album title search in the feed", () => {
  it("finds posts by their album's title", async () => {
    const user = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Technigala 26F", createdById: user.id } });
    const inAlbum = await makePost(user.id, { albumId: album.id });
    await makePost(user.id);
    const page = await loadGalleryPage(await viewerFor(user.id), { ...query, q: "technigala" });
    expect(page.posts.map((p) => p.id)).toEqual([inAlbum.id]);
  });
});

describe("album backfill", () => {
  it("changes nothing the second time", async () => {
    const [first, second] = [await makeUser(), await makeUser()];
    for (let i = 0; i < 8; i++) await makePost(i < 3 ? first.id : second.id, { caption: "#technigala-26F" });
    await makePost(first.id, { caption: "Not tagged" });

    await applyBackfillPlan(prisma, await planFromDb(prisma));
    const snapshot = async () => ({
      albums: await prisma.galleryAlbum.findMany({ orderBy: { id: "asc" } }),
      posts: await prisma.galleryPost.findMany({ orderBy: { id: "asc" }, select: { id: true, albumId: true, caption: true } }),
    });
    const afterFirst = await snapshot();
    expect(afterFirst.albums).toHaveLength(1);
    expect(afterFirst.albums[0]).toMatchObject({ title: "Technigala 26F", createdById: first.id });
    expect(afterFirst.posts.filter((p) => p.albumId === afterFirst.albums[0].id)).toHaveLength(8);
    expect(afterFirst.posts.filter((p) => p.caption === "#technigala-26F")).toHaveLength(0);

    const secondPlan = await planFromDb(prisma);
    expect(secondPlan.albums).toEqual([]);
    await applyBackfillPlan(prisma, secondPlan);
    expect(await snapshot()).toEqual(afterFirst);
  });
});

describe("term filter", () => {
  async function makeTerms() {
    const terms = [
      { code: "24S", year: 2024, season: "S" as const, sortKey: 20242, startDate: new Date("2024-03-25T00:00:00Z"), endDate: new Date("2024-06-05T00:00:00Z") },
      { code: "24X", year: 2024, season: "X" as const, sortKey: 20243, startDate: new Date("2024-06-20T00:00:00Z"), endDate: new Date("2024-08-25T00:00:00Z") },
    ];
    for (const t of terms) await prisma.term.create({ data: t });
  }

  it("counts photos per term, with a break counting toward the term before it", async () => {
    await makeTerms();
    const ann = await makeUser();
    const bo = await makeUser();
    await makePost(ann.id, { feedAt: new Date("2024-04-10T12:00:00Z") });
    await makePost(ann.id, { feedAt: new Date("2024-06-12T12:00:00Z") });
    await makePost(bo.id, { feedAt: new Date("2024-07-01T12:00:00Z") });
    await makePost(bo.id, { feedAt: new Date("2023-01-01T12:00:00Z") });
    const viewer = await viewerFor(ann.id);

    expect((await loadGalleryFilters(viewer, { by: null, term: null })).terms).toEqual([
      { code: "24X", count: 1 },
      { code: "24S", count: 2 },
    ]);
    expect((await loadGalleryFilters(viewer, { by: bo.id, term: null })).terms).toEqual([{ code: "24X", count: 1 }]);

    const spring = await galleryTermWindow("24S");
    const narrowed = await loadGalleryFilters(viewer, { by: null, term: spring });
    expect(narrowed.people.map((p) => [p.id, p.postCount])).toEqual([[ann.id, 2]]);

    const page = await loadGalleryPage(viewer, { ...query, term: spring });
    expect(page.posts).toHaveLength(2);
  });

  it("drops a post from the reporter's feed and counts as soon as they report it", async () => {
    await makeTerms();
    const author = await makeUser();
    const reporter = await makeUser();
    const post = await makePost(author.id, { feedAt: new Date("2024-04-10T12:00:00Z") });
    await makePost(author.id, { feedAt: new Date("2024-04-11T12:00:00Z") });
    const viewer = await viewerFor(reporter.id);

    expect((await applyGalleryIntent(request, viewer, { intent: "report", postId: post.id })).ok).toBe(true);

    expect((await loadGalleryPage(viewer, query)).posts.map((p) => p.id)).not.toContain(post.id);
    expect((await loadGalleryFilters(viewer, { by: null, term: null })).terms).toEqual([{ code: "24S", count: 1 }]);
    expect((await prisma.galleryPost.findUnique({ where: { id: post.id } }))?.hiddenAt).toBeNull();
    const forAuthor = await loadGalleryPage(await viewerFor(author.id), query);
    expect(forAuthor.posts.map((p) => p.id)).toContain(post.id);
  });
});
