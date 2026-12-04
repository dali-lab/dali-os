import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents, type EventTx } from "~/lib/events/emit.server";
import { fullName } from "~/lib/display";
import {
  GALLERY_ALBUMS_PAGE_SIZE,
  GALLERY_ALBUM_SEARCH_LIMIT,
  GALLERY_YEAR_AGO_PHOTOS,
  albumYear,
  parseAlbumTitle,
  pickPastYearAlbum,
  shouldFoldAlbum,
} from "~/community/lib/gallery";
import { galleryImageUrl, visibleTo, type GalleryViewer } from "./gallery-base.server";

export class AlbumRefusal extends Error {
  constructor(
    readonly status: number,
    message?: string,
  ) {
    super(message ?? `Refused (${status})`);
  }
}

const COVER_SELECT = {
  id: true,
  imageKey: true,
  displayKey: true,
  thumbKey: true,
  width: true,
  height: true,
  color: true,
} satisfies Prisma.GalleryPostSelect;
type CoverRow = Prisma.GalleryPostGetPayload<{ select: typeof COVER_SELECT }>;

const FEED_ASC = [{ feedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] as const;

async function coverImage(row: CoverRow): Promise<{ imageUrl: string | null; width: number; height: number; color: string }>;
async function coverImage(
  row: CoverRow | undefined,
): Promise<{ imageUrl: string | null; width: number; height: number; color: string | null }>;
async function coverImage(
  row: CoverRow | undefined,
): Promise<{ imageUrl: string | null; width: number; height: number; color: string | null }> {
  if (!row) return { imageUrl: null, width: 4, height: 3, color: null };
  return {
    imageUrl: await galleryImageUrl(row.thumbKey ?? row.displayKey ?? row.imageKey),
    width: row.width,
    height: row.height,
    color: row.color,
  };
}

async function coversFor(
  viewer: GalleryViewer,
  albums: { id: string; coverPostId: string | null }[],
): Promise<Map<string, CoverRow>> {
  const ids = albums.map((a) => a.id);
  if (ids.length === 0) return new Map();
  const pinned = albums.flatMap((a) => (a.coverPostId ? [a.coverPostId] : []));
  const [pinnedRows, firstRows] = await Promise.all([
    pinned.length
      ? prisma.galleryPost.findMany({
          where: { AND: [{ id: { in: pinned } }, { albumId: { in: ids } }, visibleTo(viewer)] },
          select: { ...COVER_SELECT, albumId: true },
        })
      : [],
    prisma.$queryRaw<(CoverRow & { albumId: string })[]>`
      SELECT DISTINCT ON ("albumId") "id", "albumId", "imageKey", "displayKey", "thumbKey", "width", "height", "color"
      FROM "GalleryPost"
      WHERE "albumId" = ANY(${ids}::text[]) AND (${viewer.core}::boolean OR (("hiddenAt" IS NULL OR "authorId" = ${viewer.id})
        AND NOT EXISTS (SELECT 1 FROM "GalleryReport" r WHERE r."postId" = "GalleryPost"."id" AND r."reporterId" = ${viewer.id})))
      ORDER BY "albumId", "feedAt" ASC, "createdAt" ASC, "id" ASC`,
  ]);
  const covers = new Map<string, CoverRow>();
  for (const r of firstRows) if (r.albumId) covers.set(r.albumId, r);
  for (const r of pinnedRows) if (r.albumId) covers.set(r.albumId, r);
  return covers;
}

async function contributorsFor(viewer: GalleryViewer, albumIds: string[]) {
  const groups = await prisma.galleryPost.groupBy({
    by: ["albumId", "authorId"],
    where: { AND: [{ albumId: { in: albumIds } }, visibleTo(viewer)] },
    _count: { _all: true },
  });
  const byAlbum = new Map<string, { authorId: string; count: number }[]>();
  for (const g of groups) {
    if (!g.albumId) continue;
    const list = byAlbum.get(g.albumId) ?? [];
    list.push({ authorId: g.authorId, count: g._count._all });
    byAlbum.set(g.albumId, list);
  }
  for (const list of byAlbum.values()) list.sort((a, b) => b.count - a.count);
  const top = new Set([...byAlbum.values()].flatMap((l) => l.slice(0, 3).map((c) => c.authorId)));
  const users = top.size
    ? await prisma.user.findMany({
        where: { id: { in: [...top] } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const names = new Map(users.map((u) => [u.id, fullName(u)]));
  return (albumId: string) => {
    const list = byAlbum.get(albumId) ?? [];
    return {
      contributorCount: list.length,
      contributors: list.slice(0, 3).map((c) => ({ id: c.authorId, name: names.get(c.authorId) ?? "" })),
    };
  };
}

export type AlbumTile = {
  kind: "album";
  /** The newest photo's id, so the tile sorts and pages like that photo. */
  id: string;
  albumId: string;
  title: string;
  count: number;
  feedAt: string;
  createdAt: string;
  imageUrl: string | null;
  width: number;
  height: number;
  color: string | null;
  contributorCount: number;
  contributors: { id: string; name: string }[];
};

type RawFoldedAlbum = Omit<AlbumTile, "imageUrl" | "width" | "height" | "color"> & { cover: CoverRow | undefined };

export async function loadFoldedAlbums(viewer: GalleryViewer): Promise<RawFoldedAlbum[]> {
  const groups = await prisma.galleryPost.groupBy({
    by: ["albumId"],
    where: { AND: [visibleTo(viewer), { albumId: { not: null } }] },
    _count: { _all: true },
    _max: { feedAt: true },
  });
  const counts = new Map<string, number>();
  for (const g of groups) if (g.albumId && shouldFoldAlbum(g._count._all)) counts.set(g.albumId, g._count._all);
  if (counts.size === 0) return [];
  const ids = [...counts.keys()];
  const [albums, newest, contributorsOf] = await Promise.all([
    prisma.galleryAlbum.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, coverPostId: true } }),
    prisma.$queryRaw<{ id: string; albumId: string; feedAt: Date; createdAt: Date }[]>`
      SELECT DISTINCT ON ("albumId") "id", "albumId", "feedAt", "createdAt"
      FROM "GalleryPost"
      WHERE "albumId" = ANY(${ids}::text[]) AND (${viewer.core}::boolean OR (("hiddenAt" IS NULL OR "authorId" = ${viewer.id})
        AND NOT EXISTS (SELECT 1 FROM "GalleryReport" r WHERE r."postId" = "GalleryPost"."id" AND r."reporterId" = ${viewer.id})))
      ORDER BY "albumId", "feedAt" DESC, "createdAt" DESC, "id" DESC`,
    contributorsFor(viewer, ids),
  ]);
  const covers = await coversFor(viewer, albums);
  const newestBy = new Map(newest.map((n) => [n.albumId, n]));
  return albums.flatMap((a) => {
    const n = newestBy.get(a.id);
    if (!n) return [];
    return [
      {
        kind: "album" as const,
        id: n.id,
        albumId: a.id,
        title: a.title,
        count: counts.get(a.id) ?? 0,
        feedAt: n.feedAt.toISOString(),
        createdAt: n.createdAt.toISOString(),
        cover: covers.get(a.id),
        ...contributorsOf(a.id),
      },
    ];
  });
}

export async function toAlbumTile({ cover, ...rest }: RawFoldedAlbum): Promise<AlbumTile> {
  return { ...rest, ...(await coverImage(cover)) };
}

export const unfoldedAlbumFilter = (foldedIds: string[]): Prisma.GalleryPostWhereInput =>
  foldedIds.length === 0 ? {} : { OR: [{ albumId: null }, { albumId: { notIn: foldedIds } }] };

export type AlbumCard = {
  id: string;
  title: string;
  count: number;
  date: string;
  imageUrl: string | null;
  width: number;
  height: number;
  color: string | null;
};

export async function loadAlbumsGrid(viewer: GalleryViewer, cursor: string | null) {
  const offset = Math.max(0, Number.parseInt(cursor ?? "0", 10) || 0);
  const groups = await prisma.galleryPost.groupBy({
    by: ["albumId"],
    where: { AND: [visibleTo(viewer), { albumId: { not: null } }] },
    _count: { _all: true },
    _min: { feedAt: true },
    orderBy: [{ _min: { feedAt: "desc" } }, { albumId: "desc" }],
    take: GALLERY_ALBUMS_PAGE_SIZE + 1,
    skip: offset,
  });
  const more = groups.length > GALLERY_ALBUMS_PAGE_SIZE;
  const page = (more ? groups.slice(0, GALLERY_ALBUMS_PAGE_SIZE) : groups).filter(
    (g): g is typeof g & { albumId: string } => g.albumId !== null,
  );
  const albums = page.length
    ? await prisma.galleryAlbum.findMany({
        where: { id: { in: page.map((g) => g.albumId) } },
        select: { id: true, title: true, coverPostId: true },
      })
    : [];
  const covers = await coversFor(viewer, albums);
  const byId = new Map(albums.map((a) => [a.id, a]));
  const cards: AlbumCard[] = await Promise.all(
    page.flatMap((g) => {
      const album = byId.get(g.albumId);
      if (!album) return [];
      return [
        (async () => ({
          id: album.id,
          title: album.title,
          count: g._count._all,
          date: (g._min.feedAt ?? new Date(0)).toISOString(),
          ...(await coverImage(covers.get(album.id))),
        }))(),
      ];
    }),
  );
  return { albums: cards, nextCursor: more ? String(offset + GALLERY_ALBUMS_PAGE_SIZE) : null };
}

export async function searchAlbums(viewer: GalleryViewer, q: string) {
  const term = q.trim().slice(0, 100);
  const rows = await prisma.galleryAlbum.findMany({
    where: {
      OR: [{ posts: { some: visibleTo(viewer) } }, { createdById: viewer.id }],
      ...(term ? { title: { contains: term, mode: "insensitive" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: GALLERY_ALBUM_SEARCH_LIMIT,
    select: { id: true, title: true, _count: { select: { posts: { where: visibleTo(viewer) } } } },
  });
  return rows.map((r) => ({ id: r.id, title: r.title, count: r._count.posts }));
}

export type AlbumHeader = {
  id: string;
  title: string;
  count: number;
  hiddenCount: number;
  date: string | null;
  coverPostId: string | null;
  createdById: string | null;
  canManage: boolean;
  contributorCount: number;
  contributors: { id: string; name: string }[];
};

export async function loadAlbumHeader(viewer: GalleryViewer, albumId: string): Promise<AlbumHeader | null> {
  const album = await prisma.galleryAlbum.findUnique({
    where: { id: albumId },
    select: { id: true, title: true, coverPostId: true, createdById: true },
  });
  if (!album) return null;
  const [agg, hiddenCount, contributorsOf] = await Promise.all([
    prisma.galleryPost.aggregate({
      where: { AND: [{ albumId }, visibleTo(viewer)] },
      _count: { _all: true },
      _min: { feedAt: true },
    }),
    viewer.core ? prisma.galleryPost.count({ where: { albumId, hiddenAt: { not: null } } }) : 0,
    contributorsFor(viewer, [albumId]),
  ]);
  return {
    id: album.id,
    title: album.title,
    count: agg._count._all,
    hiddenCount,
    date: agg._min.feedAt?.toISOString() ?? null,
    coverPostId: album.coverPostId,
    createdById: album.createdById,
    canManage: viewer.core || album.createdById === viewer.id,
    ...contributorsOf(albumId),
  };
}

export type YearAgo = {
  year: number;
  albumId: string;
  title: string;
  count: number;
  photos: { id: string; imageUrl: string | null; width: number; height: number; color: string }[];
};

export async function loadYearAgo(viewer: GalleryViewer, now = new Date()): Promise<YearAgo | null> {
  const groups = await prisma.galleryPost.groupBy({
    by: ["albumId"],
    where: { AND: [visibleTo(viewer), { albumId: { not: null } }] },
    _count: { _all: true },
    _min: { feedAt: true },
  });
  const candidates = groups.flatMap((g) =>
    g.albumId && g._min.feedAt ? [{ id: g.albumId, date: g._min.feedAt, count: g._count._all }] : [],
  );
  const pick = pickPastYearAlbum(candidates, now);
  if (!pick) return null;
  const [album, rows] = await Promise.all([
    prisma.galleryAlbum.findUnique({ where: { id: pick.id }, select: { title: true } }),
    prisma.galleryPost.findMany({
      where: { AND: [{ albumId: pick.id }, visibleTo(viewer)] },
      orderBy: [...FEED_ASC],
      take: GALLERY_YEAR_AGO_PHOTOS,
      select: COVER_SELECT,
    }),
  ]);
  if (!album) return null;
  const photos = await Promise.all(rows.map(async (r) => ({ id: r.id, ...(await coverImage(r)) })));
  return { year: albumYear(pick.date), albumId: pick.id, title: album.title, count: pick.count, photos };
}

export async function resolveAlbum(
  db: EventTx,
  viewer: GalleryViewer,
  ref: { albumId?: string; albumTitle?: string },
  request?: Request,
): Promise<string | null> {
  if (ref.albumId) {
    const album = await db.galleryAlbum.findUnique({ where: { id: ref.albumId }, select: { id: true } });
    if (!album) throw new AlbumRefusal(404, "That album no longer exists.");
    return album.id;
  }
  if (ref.albumTitle === undefined) return null;
  const title = parseAlbumTitle(ref.albumTitle);
  if (!title) throw new AlbumRefusal(400, "Album names are 1 to 80 characters.");
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gallery-album:${title.toLowerCase()}`}))`;
  const existing = await db.galleryAlbum.findFirst({
    where: { title: { equals: title, mode: "insensitive" } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await db.galleryAlbum.create({
    data: { title, createdById: viewer.id },
    select: { id: true },
  });
  await emit(db, {
    type: "gallery_album.created",
    entityId: created.id,
    actor: memberActor(viewer.id),
    data: {},
    request,
  });
  return created.id;
}

export async function createAlbum(viewer: GalleryViewer, title: string, request?: Request): Promise<string> {
  return withEvents((tx) => resolveAlbum(tx, viewer, { albumTitle: title }, request)) as Promise<string>;
}

async function managedAlbum(viewer: GalleryViewer, albumId: string) {
  const album = await prisma.galleryAlbum.findUnique({
    where: { id: albumId },
    select: { id: true, createdById: true },
  });
  if (!album) throw new AlbumRefusal(404);
  if (!viewer.core && album.createdById !== viewer.id) throw new AlbumRefusal(403);
  return album;
}

export async function renameAlbum(viewer: GalleryViewer, albumId: string, rawTitle: string, request?: Request) {
  const title = parseAlbumTitle(rawTitle);
  if (!title) throw new AlbumRefusal(400, "Album names are 1 to 80 characters.");
  await managedAlbum(viewer, albumId);
  await withEvents(async (tx) => {
    await tx.galleryAlbum.update({ where: { id: albumId }, data: { title } });
    await emit(tx, {
      type: "gallery_album.updated",
      entityId: albumId,
      actor: memberActor(viewer.id),
      data: { change: "renamed" },
      request,
    });
  });
}

export async function setAlbumCover(viewer: GalleryViewer, albumId: string, postId: string, request?: Request) {
  await managedAlbum(viewer, albumId);
  const post = await prisma.galleryPost.findFirst({
    where: { AND: [{ id: postId }, { albumId }, visibleTo(viewer)] },
    select: { id: true },
  });
  if (!post) throw new AlbumRefusal(404, "That photo isn't in this album.");
  await withEvents(async (tx) => {
    await tx.galleryAlbum.update({ where: { id: albumId }, data: { coverPostId: postId } });
    await emit(tx, {
      type: "gallery_album.updated",
      entityId: albumId,
      actor: memberActor(viewer.id),
      data: { change: "cover" },
      request,
    });
  });
}

export async function deleteAlbum(viewer: GalleryViewer, albumId: string, request?: Request) {
  await managedAlbum(viewer, albumId);
  await withEvents(async (tx) => {
    await tx.galleryAlbum.delete({ where: { id: albumId } });
    await emit(tx, {
      type: "gallery_album.deleted",
      entityId: albumId,
      actor: memberActor(viewer.id),
      data: {},
      request,
    });
  });
}

export async function movePostToAlbum(
  viewer: GalleryViewer,
  post: { id: string; authorId: string; albumId: string | null },
  ref: { albumId?: string; albumTitle?: string },
  request?: Request,
) {
  const adding = ref.albumId !== undefined || ref.albumTitle !== undefined;
  if (adding) {
    if (post.authorId !== viewer.id) throw new AlbumRefusal(403, "Only the photo's poster can add it to an album.");
  } else {
    if (!post.albumId) return;
    if (post.authorId !== viewer.id && !viewer.core) {
      const album = await prisma.galleryAlbum.findUnique({
        where: { id: post.albumId },
        select: { createdById: true },
      });
      if (album?.createdById !== viewer.id) throw new AlbumRefusal(403);
    }
  }
  await withEvents(async (tx) => {
    const albumId = adding ? await resolveAlbum(tx, viewer, ref, request) : null;
    await tx.galleryAlbum.updateMany({ where: { coverPostId: post.id }, data: { coverPostId: null } });
    await tx.galleryPost.update({ where: { id: post.id }, data: { albumId } });
    if (albumId === post.albumId) return;
    await emit(tx, {
      type: "gallery_post.album_changed",
      entityId: post.id,
      actor: memberActor(viewer.id),
      data: { fromAlbumId: post.albumId, toAlbumId: albumId },
      request,
    });
  });
}

export async function albumZipPosts(viewer: GalleryViewer, albumId: string) {
  const album = await prisma.galleryAlbum.findUnique({ where: { id: albumId }, select: { id: true, title: true } });
  if (!album) return null;
  const posts = await prisma.galleryPost.findMany({
    where: { AND: [{ albumId }, visibleTo(viewer)] },
    orderBy: [...FEED_ASC],
    select: { id: true, caption: true, imageKey: true, displayKey: true },
  });
  return { album, posts };
}
