import { data, redirect } from "react-router";
import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import {
  emit,
  emitMany,
  memberActor,
  SYSTEM,
  withEvents,
  type AnyEmitArgs,
  type EventTx,
} from "~/lib/events/emit.server";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { getDownloadUrl, isS3Configured } from "~/lib/s3.server";
import {
  currentEmbedModel,
  embedText,
  TEXT_PAGED_TIMEOUT_MS,
  TEXT_TIMEOUT_MS,
  galleryVectorMinSim,
  isImageEmbedConfigured,
  isTextEmbedConfigured,
} from "~/lib/gallery-embed.server";
import { nearestToPost, nearestToQuery, visibility } from "./gallery-vector.server";
import { galleryImageUrl, visibleTo, type GalleryViewer } from "./gallery-base.server";
import { checkRateLimit } from "~/lib/rate-limit";
import { summarizeReactions } from "~/lib/reactions";
import { toggleReaction, withEmojiImages } from "~/lib/reactions.server";
import { notify } from "~/lib/notify.server";
import { extractHandlesFromText, notifyMentions, resolveHandles } from "~/lib/mentions.server";
import { requireCommunityViewer } from "~/community/lib/community.server";
import {
  GALLERY_COMMENT_MAX,
  GALLERY_PAGE_SIZE,
  GALLERY_REPORTS_TO_HIDE,
  GALLERY_SEARCH_CAP,
  GALLERY_SIMILAR_MMR,
  GALLERY_SIMILAR_STRIP,
  GALLERY_VECTOR_MIN_QUERY,
  GALLERY_BATCH_WINDOW_MS,
  applySimilarityCutoff,
  batchOf,
  decodeFeedCursor,
  isOffsetCursor,
  mmr,
  rrf,
  galleryDownloadName,
  galleryFeedHref,
  mergeFeedTiles,
  parseNewPosts,
  parseTermCode,
  type FeedKey,
} from "~/community/lib/gallery";
import {
  AlbumRefusal,
  type AlbumTile,
  createAlbum,
  deleteAlbum,
  loadAlbumHeader,
  loadFoldedAlbums,
  movePostToAlbum,
  renameAlbum,
  resolveAlbum,
  setAlbumCover,
  toAlbumTile,
  unfoldedAlbumFilter,
} from "./gallery-albums.server";

export { galleryImageUrl, visibleTo, type GalleryViewer };

export async function requireGalleryViewer(request: Request): Promise<GalleryViewer> {
  const { user, core } = await requireCommunityViewer(request);
  return { id: user.sub, core, name: fullName(user) || user.email };
}

const AUTHOR_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
  classYear: true,
} as const;

const TILE_SELECT = {
  id: true,
  authorId: true,
  imageKey: true,
  displayKey: true,
  thumbKey: true,
  width: true,
  height: true,
  color: true,
  caption: true,
  hiddenAt: true,
  createdAt: true,
  takenAt: true,
  feedAt: true,
  album: { select: { id: true, title: true, createdById: true } },
  author: { select: AUTHOR_SELECT },
  reactions: { select: { emoji: true, userId: true, createdAt: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.GalleryPostSelect;

type AuthorRow = Prisma.UserGetPayload<{ select: typeof AUTHOR_SELECT }>;
type TileRow = Prisma.GalleryPostGetPayload<{ select: typeof TILE_SELECT }>;

// One presign per distinct person across a response.
function personResolver() {
  const photos = new Map<string, Promise<string | null>>();
  return async (a: AuthorRow) => {
    if (!photos.has(a.id)) photos.set(a.id, resolvePhotoUrl(a.photoUrl));
    return {
      id: a.id,
      name: fullName(a),
      classYear: a.classYear,
      photoUrl: await photos.get(a.id)!,
    };
  };
}

async function toTiles(rows: TileRow[], viewer: GalleryViewer, { display = false }: { display?: boolean } = {}) {
  const person = personResolver();
  const tiles = await Promise.all(
    rows.map(async (r) => ({
      kind: "post" as const,
      id: r.id,
      imageUrl: await galleryImageUrl(r.thumbKey ?? r.displayKey ?? r.imageKey),
      displayUrl: display ? await galleryImageUrl(r.displayKey ?? r.imageKey) : null,
      width: r.width,
      height: r.height,
      color: r.color,
      caption: r.caption,
      hidden: r.hiddenAt !== null,
      createdAt: r.createdAt.toISOString(),
      takenAt: r.takenAt?.toISOString() ?? null,
      feedAt: r.feedAt.toISOString(),
      albumId: r.album?.id ?? null,
      albumTitle: r.album?.title ?? null,
      author: await person(r.author),
      reactions: summarizeReactions(r.reactions, viewer.id),
      commentCount: r._count.comments,
      mine: r.author.id === viewer.id,
      canModerate: viewer.core,
      canRemoveFromAlbum:
        Boolean(r.album) && (r.author.id === viewer.id || viewer.core || r.album?.createdById === viewer.id),
    })),
  );
  return withEmojiImages(tiles);
}

export type GalleryTileData = Awaited<ReturnType<typeof toTiles>>[number];
export type FeedTile = GalleryTileData | AlbumTile;

/** A term runs until the next one starts, so photos from a break land in the term before it. */
export type TermWindow = { code: string; from: Date; to: Date | null };

export type FeedQuery = {
  /** One person's posts: the filter a name opens. */
  by: string | null;
  term?: TermWindow | null;
  q: string;
  cursor: string | null;
  excludeId?: string;
  album?: string | null;
};

export async function galleryTermWindow(code: string | null): Promise<TermWindow | null> {
  const parsed = parseTermCode(code);
  if (!parsed) return null;
  const term = await prisma.term.findUnique({ where: { code: parsed }, select: { startDate: true, sortKey: true } });
  if (!term) return null;
  const next = await prisma.term.findFirst({
    where: { sortKey: { gt: term.sortKey } },
    orderBy: { sortKey: "asc" },
    select: { startDate: true },
  });
  return { code: parsed, from: term.startDate, to: next?.startDate ?? null };
}

/** The feed's filters from its URL; a term code that names no term comes back as `badTerm`. */
export async function parseFeedQuery(url: URL): Promise<FeedQuery & { badTerm: boolean }> {
  const code = url.searchParams.get("term");
  const term = code ? await galleryTermWindow(code) : null;
  return {
    by: url.searchParams.get("by") || null,
    term,
    q: (url.searchParams.get("q") ?? "").trim().slice(0, 100),
    cursor: url.searchParams.get("cursor") || null,
    album: url.searchParams.get("album") || null,
    badTerm: Boolean(code) && !term,
  };
}

const termWhere = (term: TermWindow): Prisma.GalleryPostWhereInput => ({
  feedAt: { gte: term.from, ...(term.to ? { lt: term.to } : {}) },
});

const searchWords = (q: string) => q.split(/\s+/).filter(Boolean);

function feedWhere(viewer: GalleryViewer, query: FeedQuery): Prisma.GalleryPostWhereInput {
  const and: Prisma.GalleryPostWhereInput[] = [visibleTo(viewer)];
  if (query.by) and.push({ authorId: query.by });
  if (query.term) and.push(termWhere(query.term));
  if (query.album) and.push({ albumId: query.album });
  if (query.excludeId) and.push({ id: { not: query.excludeId } });
  for (const word of searchWords(query.q)) {
    const contains = { contains: word, mode: "insensitive" as const };
    and.push({
      OR: [
        { caption: contains },
        { author: { firstName: contains } },
        { author: { lastName: contains } },
        { album: { title: contains } },
      ],
    });
  }
  return { AND: and };
}

const cursorWhere = (key: FeedKey): Prisma.GalleryPostWhereInput => {
  const feedAt = new Date(key.feedAt);
  const createdAt = new Date(key.createdAt);
  return {
    OR: [
      { feedAt: { lt: feedAt } },
      { feedAt, createdAt: { lt: createdAt } },
      { feedAt, createdAt, id: { lt: key.id } },
    ],
  };
};

const FEED_ORDER = [{ feedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }] as const;
const ALBUM_ORDER = [{ feedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] as const;

async function loadFoldedPage(viewer: GalleryViewer, query: FeedQuery) {
  const folded = await loadFoldedAlbums(viewer);
  const cursor = query.cursor ? decodeFeedCursor(query.cursor) : null;
  const rows = await prisma.galleryPost.findMany({
    where: {
      AND: [
        feedWhere(viewer, query),
        unfoldedAlbumFilter(folded.map((a) => a.albumId)),
        ...(cursor ? [cursorWhere(cursor)] : []),
      ],
    },
    orderBy: [...FEED_ORDER],
    take: GALLERY_PAGE_SIZE + 1,
    select: TILE_SELECT,
  });
  const keyed = rows.map((row) => ({
    row,
    feedAt: row.feedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    id: row.id,
  }));
  const { tiles, nextCursor } = mergeFeedTiles(keyed, folded, cursor, GALLERY_PAGE_SIZE);
  const postTiles = await toTiles(
    tiles.flatMap((t) => ("row" in t ? [t.row] : [])),
    viewer,
  );
  const byId = new Map(postTiles.map((p) => [p.id, p]));
  const merged = await Promise.all(
    tiles.map((t) => ("row" in t ? byId.get(t.id)! : toAlbumTile(t))),
  );
  return {
    posts: merged.filter((t): t is GalleryTileData => t.kind === "post"),
    tiles: merged,
    nextCursor,
    total: null as number | null,
  };
}

async function vectorHits(viewer: GalleryViewer, query: FeedQuery) {
  if (query.q.length < GALLERY_VECTOR_MIN_QUERY || !isTextEmbedConfigured()) return [];
  const embedded = await embedText(query.q, {
    timeoutMs: isOffsetCursor(query.cursor) ? TEXT_PAGED_TIMEOUT_MS : TEXT_TIMEOUT_MS,
  });
  if (!embedded || embedded.model !== currentEmbedModel()) return [];
  try {
    const hits = await nearestToQuery(viewer, embedded.vector, embedded.model, {
      by: query.by,
      album: query.album ?? null,
      term: query.term ?? null,
    });
    return applySimilarityCutoff(hits, galleryVectorMinSim());
  } catch (err) {
    console.error("[gallery] vector search failed", err);
    return [];
  }
}

// Name and caption matches and photos that look like the words, fused by rank.
// The fused list is capped, so it pages by offset rather than by id.
async function loadSearchPage(viewer: GalleryViewer, query: FeedQuery) {
  const offset = isOffsetCursor(query.cursor) ? Number(query.cursor) : 0;
  const [named, vector] = await Promise.all([
    prisma.galleryPost.findMany({
      where: feedWhere(viewer, query),
      orderBy: [...FEED_ORDER],
      take: GALLERY_SEARCH_CAP,
      select: { id: true },
    }),
    vectorHits(viewer, query),
  ]);
  const ids = rrf([named.map((r) => r.id), vector.map((h) => h.id)]).slice(0, GALLERY_SEARCH_CAP);
  const pageIds = ids.slice(offset, offset + GALLERY_PAGE_SIZE);
  const rows = pageIds.length
    ? await prisma.galleryPost.findMany({
        where: { AND: [visibleTo(viewer), { id: { in: pageIds } }] },
        select: TILE_SELECT,
      })
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = pageIds.flatMap((id) => byId.get(id) ?? []);
  const posts = await toTiles(ordered, viewer, { display: Boolean(query.album) });
  const end = offset + GALLERY_PAGE_SIZE;
  return {
    posts,
    tiles: posts as FeedTile[],
    nextCursor: end < ids.length ? String(end) : null,
    total: ids.length as number | null,
  };
}

/** One page of the feed, most recently taken first, plus the cursor for the next page. */
export async function loadGalleryPage(
  viewer: GalleryViewer,
  query: FeedQuery,
  { fold = false }: { fold?: boolean } = {},
) {
  const unfiltered = !query.by && !query.term && !query.q && !query.album;
  if (fold && unfiltered) return loadFoldedPage(viewer, query);
  const fused = query.q && !query.excludeId && (isOffsetCursor(query.cursor) || (query.q.length >= GALLERY_VECTOR_MIN_QUERY && isTextEmbedConfigured()));
  if (fused) return loadSearchPage(viewer, query);
  const rows = await prisma.galleryPost.findMany({
    where: feedWhere(viewer, query),
    orderBy: query.album ? [...ALBUM_ORDER] : [...FEED_ORDER],
    take: GALLERY_PAGE_SIZE + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    select: TILE_SELECT,
  });
  const more = rows.length > GALLERY_PAGE_SIZE;
  const page = more ? rows.slice(0, GALLERY_PAGE_SIZE) : rows;
  const posts = await toTiles(page, viewer, { display: Boolean(query.album) });
  return {
    posts,
    tiles: posts as FeedTile[],
    nextCursor: more ? page[page.length - 1].id : null,
    total: null as number | null,
  };
}

export type SimilarStrip =
  | { kind: "album"; albumId: string; title: string; count: number; date: string | null; posts: GalleryTileData[] }
  | { kind: "batch"; posts: GalleryTileData[] };

async function stripRows(viewer: GalleryViewer, target: { id: string; authorId: string; albumId: string | null; createdAt: Date }) {
  const others = { id: { not: target.id } };
  if (target.albumId) {
    const [rows, header] = await Promise.all([
      prisma.galleryPost.findMany({
        where: { AND: [{ albumId: target.albumId }, others, visibleTo(viewer)] },
        orderBy: [...ALBUM_ORDER],
        take: GALLERY_SIMILAR_STRIP,
        select: TILE_SELECT,
      }),
      loadAlbumHeader(viewer, target.albumId),
    ]);
    if (rows.length > 0 && header) return { rows, album: header };
  }
  const at = target.createdAt.getTime();
  const near = await prisma.galleryPost.findMany({
    where: {
      AND: [
        { authorId: target.authorId },
        others,
        { createdAt: { gt: new Date(at - GALLERY_BATCH_WINDOW_MS), lt: new Date(at + GALLERY_BATCH_WINDOW_MS) } },
        visibleTo(viewer),
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    select: TILE_SELECT,
  });
  return { rows: batchOf(target, near).slice(0, GALLERY_SIMILAR_STRIP), album: null };
}

/** The post page's two sections: a strip from its album or upload set, then photos that look like it. */
export async function loadSimilarPosts(viewer: GalleryViewer, postId: string) {
  const target = await prisma.galleryPost.findFirst({
    where: { AND: [{ id: postId }, visibleTo(viewer)] },
    select: { id: true, authorId: true, albumId: true, createdAt: true },
  });
  if (!target) return null;
  const strip = await stripRows(viewer, target);
  const taken = new Set([target.id, ...strip.rows.map((r) => r.id)]);

  let nearest: Awaited<ReturnType<typeof nearestToPost>> = null;
  if (isImageEmbedConfigured()) {
    try {
      nearest = await nearestToPost(viewer, postId, currentEmbedModel());
    } catch (err) {
      console.error("[gallery] similar lookup failed", err);
    }
  }
  const pickedIds = nearest
    ? mmr(
        nearest.filter((c) => !taken.has(c.id)),
        GALLERY_SIMILAR_MMR,
      ).map((c) => c.id)
    : [];
  pickedIds.forEach((id) => taken.add(id));

  const [pickedRows, fill] = await Promise.all([
    pickedIds.length
      ? prisma.galleryPost.findMany({
          where: { AND: [visibleTo(viewer), { id: { in: pickedIds } }] },
          select: TILE_SELECT,
        })
      : [],
    prisma.galleryPost.findMany({
      where: { AND: [visibleTo(viewer), { id: { notIn: [...taken] } }] },
      orderBy: [...FEED_ORDER],
      take: GALLERY_PAGE_SIZE - pickedIds.length,
      select: TILE_SELECT,
    }),
  ]);
  const byId = new Map(pickedRows.map((r) => [r.id, r]));
  const similarRows = [...pickedIds.flatMap((id) => byId.get(id) ?? []), ...fill];
  const tiles = await toTiles([...strip.rows, ...similarRows], viewer);
  const stripTiles = tiles.slice(0, strip.rows.length);
  const album = strip.album;
  return {
    strip: (stripTiles.length === 0
      ? null
      : album
        ? { kind: "album", albumId: album.id, title: album.title, count: album.count, date: album.date, posts: stripTiles }
        : { kind: "batch", posts: stripTiles }) as SimilarStrip | null,
    similar: tiles.slice(strip.rows.length),
    matched: pickedIds.length > 0,
  };
}

/** The newest photos for a highlights surface; hidden posts stay off it for everyone. */
export async function loadGalleryHighlights(viewer: GalleryViewer, count: number, opts: { display?: boolean } = {}) {
  const rows = await prisma.galleryPost.findMany({
    where: { ...visibleTo(viewer), hiddenAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: count,
    select: TILE_SELECT,
  });
  return toTiles(rows, viewer, opts);
}

const PEOPLE_LIMIT = 5;

/** People whose name matches every search word and who have a post the viewer can see. */
export async function searchGalleryPeople(viewer: GalleryViewer, q: string) {
  const words = searchWords(q);
  if (words.length === 0) return [];
  const visible = visibleTo(viewer);
  const rows = await prisma.user.findMany({
    where: {
      AND: [
        { galleryPosts: { some: visible } },
        ...words.map((word) => {
          const contains = { contains: word, mode: "insensitive" as const };
          return { OR: [{ firstName: contains }, { lastName: contains }] };
        }),
      ],
    },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    take: PEOPLE_LIMIT,
    select: { ...AUTHOR_SELECT, _count: { select: { galleryPosts: { where: visible } } } },
  });
  const person = personResolver();
  return Promise.all(
    rows.map(async (r) => ({ ...(await person(r)), postCount: r._count.galleryPosts })),
  );
}

export type GalleryPerson = Awaited<ReturnType<typeof searchGalleryPeople>>[number];

/** The person a `by` filter names, with how many of their posts the viewer can see. */
export async function loadGalleryPerson(
  viewer: GalleryViewer,
  userId: string,
): Promise<GalleryPerson | null> {
  const visible = visibleTo(viewer);
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { ...AUTHOR_SELECT, _count: { select: { galleryPosts: { where: visible } } } },
  });
  if (!row) return null;
  return { ...(await personResolver()(row)), postCount: row._count.galleryPosts };
}

const FILTER_PEOPLE_MAX = 200;

/**
 * The Filter menu: everyone with a photo the viewer can see and every term with
 * one, each with a count. Each list narrows to the other filter when it is on.
 * The viewer comes first among people.
 */
export async function loadGalleryFilters(
  viewer: GalleryViewer,
  { by, term }: { by: string | null; term: TermWindow | null },
) {
  const [groups, terms] = await Promise.all([
    prisma.galleryPost.groupBy({
      by: ["authorId"],
      where: { AND: [visibleTo(viewer), ...(term ? [termWhere(term)] : [])] },
      _count: { _all: true },
      orderBy: { _count: { authorId: "desc" } },
      take: FILTER_PEOPLE_MAX,
    }),
    galleryTermCounts(viewer, by),
  ]);
  const users = await prisma.user.findMany({
    where: { id: { in: groups.map((g) => g.authorId) } },
    select: AUTHOR_SELECT,
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  const person = personResolver();
  const people = await Promise.all(
    groups.flatMap((g) => {
      const user = byId.get(g.authorId);
      return user ? [person(user).then((p) => ({ ...p, postCount: g._count._all }))] : [];
    }),
  );
  const you = people.findIndex((p) => p.id === viewer.id);
  if (you > 0) people.unshift(...people.splice(you, 1));
  return { people, terms };
}

export type GalleryFilters = Awaited<ReturnType<typeof loadGalleryFilters>>;

async function galleryTermCounts(viewer: GalleryViewer, by: string | null) {
  const params: unknown[] = [];
  let where = `TRUE${visibility(viewer, params)}`;
  if (by) {
    params.push(by);
    where += ` AND p."authorId" = $${params.length}`;
  }
  return prisma.$queryRawUnsafe<{ code: string; count: number }[]>(
    `SELECT t."code", COUNT(p."id")::int AS count
     FROM (
       SELECT "code", "sortKey", "startDate", LEAD("startDate") OVER (ORDER BY "sortKey") AS "nextStart"
       FROM "Term"
     ) t
     JOIN "GalleryPost" p ON p."feedAt" >= t."startDate" AND (t."nextStart" IS NULL OR p."feedAt" < t."nextStart")
     WHERE ${where}
     GROUP BY t."code", t."sortKey"
     ORDER BY t."sortKey" DESC`,
    ...params,
  );
}

/** A link that saves the original instead of opening it: S3 answers with Content-Disposition: attachment. */
export async function galleryDownloadUrl(viewer: GalleryViewer, postId: string) {
  const post = await prisma.galleryPost.findFirst({
    where: { AND: [{ id: postId }, visibleTo(viewer)] },
    select: { imageKey: true, caption: true },
  });
  if (!post) return null;
  if (!isS3Configured()) return `/api/upload/raw?key=${encodeURIComponent(post.imageKey)}`;
  return getDownloadUrl(post.imageKey, {
    fileName: galleryDownloadName(post.caption, post.imageKey),
  });
}

/** When the gallery began, for the "That's everything" line at the end of the feed. */
export async function firstPostAt(viewer: GalleryViewer) {
  const first = await prisma.galleryPost.findFirst({
    where: visibleTo(viewer),
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  return first?.createdAt.toISOString() ?? null;
}

/** Visible posts that would sort above `since`, for the "N new posts" pill. */
export async function countNewerPosts(viewer: GalleryViewer, since: Date) {
  return prisma.galleryPost.count({
    where: { AND: [visibleTo(viewer), { feedAt: { gt: since } }] },
  });
}

export async function loadGalleryPost(viewer: GalleryViewer, postId: string) {
  const row = await prisma.galleryPost.findFirst({
    where: { AND: [{ id: postId }, visibleTo(viewer)] },
    select: {
      ...TILE_SELECT,
      reactions: {
        select: {
          emoji: true,
          userId: true,
          createdAt: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
      comments: {
        orderBy: { createdAt: "asc" },
        select: { id: true, body: true, createdAt: true, author: { select: AUTHOR_SELECT } },
      },
      reports: { select: { reporterId: true } },
    },
  });
  if (!row) return null;
  const person = personResolver();
  const [[tile], fullImageUrl] = await Promise.all([
    toTiles([row], viewer),
    galleryImageUrl(row.displayKey ?? row.imageKey),
  ]);
  return {
    ...tile,
    fullImageUrl,
    reportCount: row.reports.length,
    reportedByMe: row.reports.some((r) => r.reporterId === viewer.id),
    comments: await Promise.all(
      row.comments.map(async (c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        author: await person(c.author),
        canDelete: viewer.core || c.author.id === viewer.id,
      })),
    ),
  };
}

export type GalleryPostDetail = NonNullable<Awaited<ReturnType<typeof loadGalleryPost>>>;

export type GalleryIntentResult =
  | { ok: true; created?: number; albumId?: string }
  | { ok: false; status: number; error?: string };

const fail = (status: number, error?: string): GalleryIntentResult => ({ ok: false, status, error });

async function visiblePost(viewer: GalleryViewer, id: string) {
  return prisma.galleryPost.findFirst({
    where: { AND: [{ id }, visibleTo(viewer)] },
    select: { id: true, authorId: true, caption: true, albumId: true },
  });
}

function captionPreview(caption: string | null) {
  return caption ? `"${caption.length > 80 ? `${caption.slice(0, 79)}…` : caption}"` : "Your photo";
}

function albumRefFrom(fields: Record<string, string>): { albumId?: string; albumTitle?: string } | null {
  const albumId = (fields.albumId ?? "").trim();
  if (albumId) return { albumId };
  if ((fields.albumTitle ?? "").trim()) return { albumTitle: fields.albumTitle };
  return null;
}

async function withAlbums(run: () => Promise<GalleryIntentResult>): Promise<GalleryIntentResult> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof AlbumRefusal) return fail(err.status, err.message);
    throw err;
  }
}

// Returned, not thrown: every intent posts through a fetcher, and a thrown
// response would replace the feed with the error boundary.
export async function galleryAction(request: Request, viewer: GalleryViewer) {
  const form = await request.formData();
  const fields: Record<string, string> = {};
  for (const [name, value] of form) if (typeof value === "string") fields[name] = value;
  const result = await applyGalleryIntent(request, viewer, fields);
  if (result.ok) return fields.intent === "album-delete" ? redirect(galleryFeedHref({ view: "albums" })) : result;
  return data({ ok: false as const, error: result.error }, { status: result.status });
}

/** One gallery write, shared by the feed and post page actions and MCP. `fields.intent` names it. */
export async function applyGalleryIntent(
  request: Request,
  viewer: GalleryViewer,
  fields: Record<string, string>,
): Promise<GalleryIntentResult> {
  const text = (name: string) => (fields[name] ?? "").trim();
  const postId = text("postId");
  const link = `/community/gallery/${postId}`;

  switch (fields.intent) {
    case "create": {
      const limited = checkRateLimit(request, { max: 10, windowMs: 60_000 }, `gallery:${viewer.id}`);
      if (limited) return fail(429, "Too many uploads. Try again in a minute.");
      const posts = parseNewPosts(text("posts"), viewer.id);
      if (!posts) return fail(400, "Some photos could not be posted.");
      const albumRef = albumRefFrom(fields);
      // createMany can't promise order, so stamp each a millisecond apart: the
      // first photo in the composer stays first in the feed.
      const now = Date.now();
      const rows = (albumId?: string) =>
        posts.map((p, i) => {
          const createdAt = new Date(now + (posts.length - 1 - i));
          const takenAt = p.takenAt ? new Date(p.takenAt) : null;
          return {
            ...p,
            takenAt,
            feedAt: takenAt ?? createdAt,
            authorId: viewer.id,
            createdAt,
            ...(albumId ? { albumId } : {}),
          };
        });
      const insertPosts = async (tx: EventTx, albumId: string | null) => {
        const created = await tx.galleryPost.createManyAndReturn({
          data: rows(albumId ?? undefined),
          select: { id: true },
        });
        await emitMany(
          tx,
          created.map(
            (post): AnyEmitArgs => ({
              type: "gallery_post.created",
              entityId: post.id,
              actor: memberActor(viewer.id),
              data: { albumId },
              request,
            }),
          ),
        );
      };
      if (!albumRef) {
        await withEvents((tx) => insertPosts(tx, null));
        return { ok: true, created: posts.length };
      }
      return withAlbums(async () => {
        const albumId = await withEvents(async (tx) => {
          const id = await resolveAlbum(tx, viewer, albumRef, request);
          await insertPosts(tx, id);
          return id;
        });
        return { ok: true, created: posts.length, ...(albumId ? { albumId } : {}) };
      });
    }
    case "react": {
      const limited = checkRateLimit(request, { max: 60, windowMs: 60_000 }, `gallery-react:${viewer.id}`);
      if (limited) return fail(429);
      const emoji = text("emoji");
      const post = await visiblePost(viewer, postId);
      if (!post) return fail(404);
      const mine = { postId, userId: viewer.id, emoji };
      const result = await toggleReaction(
        {
          remove: async () => (await prisma.galleryReaction.deleteMany({ where: mine })).count,
          usedEmoji: async () =>
            (
              await prisma.galleryReaction.findMany({
                where: { postId },
                select: { emoji: true },
                distinct: ["emoji"],
              })
            ).map((r) => r.emoji),
          add: () =>
            prisma.galleryReaction.upsert({
              where: { postId_userId_emoji: mine },
              create: mine,
              update: {},
            }),
        },
        emoji,
      );
      if (typeof result === "number") return fail(result);
      if (result === "added" && post.authorId !== viewer.id) {
        await notify({
          eventType: "gallery.reaction",
          createdByUserId: viewer.id,
          message: {
            vars: { personName: viewer.name, itemDetail: `${emoji} ${captionPreview(post.caption)}` },
            link,
          },
          recipients: [{ userId: post.authorId }],
        });
      }
      break;
    }
    case "comment": {
      const limited = checkRateLimit(request, { max: 30, windowMs: 60_000 }, `gallery-comment:${viewer.id}`);
      if (limited) return fail(429);
      const body = text("body");
      if (!body || body.length > GALLERY_COMMENT_MAX) return fail(400);
      const post = await visiblePost(viewer, postId);
      if (!post) return fail(404);
      await withEvents(async (tx) => {
        const comment = await tx.galleryComment.create({
          data: { postId, authorId: viewer.id, body },
          select: { id: true },
        });
        await emit(tx, {
          type: "gallery_comment.created",
          entityId: comment.id,
          actor: memberActor(viewer.id),
          data: { postId },
          request,
        });
      });
      const mentioned = new Set(await resolveHandles(extractHandlesFromText(body)));
      mentioned.delete(viewer.id);
      // A mentioned poster gets the mention, not a second "commented" ping.
      if (post.authorId !== viewer.id && !mentioned.has(post.authorId)) {
        await notify({
          eventType: "gallery.comment",
          createdByUserId: viewer.id,
          message: { vars: { personName: viewer.name, itemDetail: body }, link },
          recipients: [{ userId: post.authorId }],
        });
      }
      await notifyMentions({
        recipientUserIds: [...mentioned],
        actorId: viewer.id,
        link,
        copyKey: "mention.comment",
        preview: body,
      });
      break;
    }
    case "delete-comment":
      await withEvents(async (tx) => {
        const comment = await tx.galleryComment.findFirst({
          where: { id: text("commentId"), ...(viewer.core ? {} : { authorId: viewer.id }) },
          select: { id: true, postId: true },
        });
        if (!comment) return;
        await tx.galleryComment.delete({ where: { id: comment.id } });
        await emit(tx, {
          type: "gallery_comment.deleted",
          entityId: comment.id,
          actor: memberActor(viewer.id),
          data: { postId: comment.postId },
          request,
        });
      });
      break;
    case "delete":
      await withEvents(async (tx) => {
        const post = await tx.galleryPost.findFirst({
          where: { id: postId, authorId: viewer.id },
          select: { id: true, albumId: true },
        });
        if (!post) return;
        await tx.galleryPost.delete({ where: { id: post.id } });
        await emit(tx, {
          type: "gallery_post.deleted",
          entityId: post.id,
          actor: memberActor(viewer.id),
          data: { albumId: post.albumId },
          request,
        });
      });
      break;
    case "report": {
      const post = await visiblePost(viewer, postId);
      if (!post || post.authorId === viewer.id) return fail(404);
      const reason = text("reason").slice(0, 500) || null;
      await withEvents(async (tx) => {
        await tx.galleryReport.upsert({
          where: { postId_reporterId: { postId, reporterId: viewer.id } },
          create: { postId, reporterId: viewer.id, reason },
          update: { reason },
        });
        const reports = await tx.galleryReport.count({ where: { postId } });
        if (reports < GALLERY_REPORTS_TO_HIDE) return;
        const hidden = await tx.galleryPost.updateManyAndReturn({
          where: { id: postId, hiddenAt: null },
          data: { hiddenAt: new Date() },
          select: { id: true },
        });
        if (hidden.length === 0) return;
        await emit(tx, {
          type: "gallery_post.hidden",
          entityId: postId,
          actor: SYSTEM,
          data: { reason: "reports" },
          request,
        });
      });
      break;
    }
    case "hide":
      if (!viewer.core) return fail(403);
      await withEvents(async (tx) => {
        const hidden = await tx.galleryPost.updateManyAndReturn({
          where: { id: postId, hiddenAt: null },
          data: { hiddenAt: new Date(), hiddenById: viewer.id },
          select: { id: true },
        });
        if (hidden.length === 0) return;
        await emit(tx, {
          type: "gallery_post.hidden",
          entityId: postId,
          actor: memberActor(viewer.id),
          data: { reason: "moderation" },
          request,
        });
      });
      break;
    case "restore":
      if (!viewer.core) return fail(403);
      await withEvents(async (tx) => {
        await tx.galleryReport.deleteMany({ where: { postId } });
        const restored = await tx.galleryPost.updateManyAndReturn({
          where: { id: postId, hiddenAt: { not: null } },
          data: { hiddenAt: null, hiddenById: null },
          select: { id: true },
        });
        if (restored.length === 0) return;
        await emit(tx, {
          type: "gallery_post.restored",
          entityId: postId,
          actor: memberActor(viewer.id),
          data: {},
          request,
        });
      });
      break;
    case "album-create": {
      const limited = checkRateLimit(request, { max: 10, windowMs: 60_000 }, `gallery:${viewer.id}`);
      if (limited) return fail(429);
      return withAlbums(async () => ({ ok: true, albumId: await createAlbum(viewer, fields.title ?? "", request) }));
    }
    case "album-rename":
      return withAlbums(async () => {
        await renameAlbum(viewer, text("albumId"), fields.title ?? "", request);
        return { ok: true };
      });
    case "album-cover":
      return withAlbums(async () => {
        await setAlbumCover(viewer, text("albumId"), postId, request);
        return { ok: true };
      });
    case "album-delete":
      return withAlbums(async () => {
        await deleteAlbum(viewer, text("albumId"), request);
        return { ok: true };
      });
    case "move-to-album": {
      const post = await visiblePost(viewer, postId);
      if (!post) return fail(404);
      return withAlbums(async () => {
        await movePostToAlbum(viewer, post, albumRefFrom(fields) ?? {}, request);
        return { ok: true };
      });
    }
    default:
      return fail(400);
  }
  return { ok: true };
}
