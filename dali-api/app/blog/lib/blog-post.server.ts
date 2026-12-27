import { APPLICATION_TZ, formatDateShortInZone } from "~/lib/timezone";
import { prisma } from "~/lib/db.server";
import { resolveStoryCover } from "~/blog/lib/story-cover.server";
import { blogPostRoomName } from "~/collab/roomName";
import {
  afterCommit,
  emit,
  emitMany,
  MAX_EMIT_MANY,
  memberActor,
  withEventsTx,
  type EventTx,
} from "~/lib/events/emit.server";
import type { Prisma } from "~/generated/prisma/client";
import { requireStoriesViewer } from "~/lib/stories.server";
import { isAdmin } from "~/lib/roles";
import { fullName } from "~/lib/display";
import { blogListing } from "~/blog/lib/blog-preview";
import { decodeCursor, keysetAfter, keysetPage } from "~/lib/pagination";
import { notify } from "~/lib/notify.server";
import { adminRecipientIds } from "~/lib/promotion-notify.server";

// One post, as its read page and its write page both load it. A draft is its
// author's (and Core's) alone; to anyone else it doesn't exist. Only an Admin
// publishes: anyone else's post waits in review until one approves it.
export async function findBlogPost(viewer: { id: string; core: boolean }, postId: string) {
  const post = await prisma.blogPost.findUnique({
    where: { id: postId },
    include: { author: { select: { firstName: true, lastName: true } } },
  });
  const canEdit = !!post && (post.authorId === viewer.id || viewer.core);
  if (!post || (!post.publishedAt && !canEdit)) return null;
  return { post, canEdit, canApprove: await isAdmin(viewer.id) };
}

/** What the settings panel and the ⋯ menu need, for someone who can edit the story. */
export function storySettings(
  { post, canApprove }: Pick<Awaited<ReturnType<typeof loadBlogPost>>, "post" | "canApprove">,
  { core }: { core: boolean },
) {
  return {
    id: post.id,
    title: post.title,
    summary: post.summary ?? "",
    derivedExcerpt: post.excerpt,
    customCoverUrl: post.customCoverUrl,
    coverImageUrl: blogListing(post).coverImageUrl,
    isPublic: post.visibility === "Public",
    status: blogStatus(post),
    pinned: post.frontPageRank !== null,
    canPin: core,
    audienceLocked: !canChangeBlogAudience(post, canApprove),
  };
}
export type StorySettings = ReturnType<typeof storySettings>;

export async function loadBlogPost(request: Request, postId: string) {
  const viewer = await requireStoriesViewer(request);
  const found = await findBlogPost({ id: viewer.user.sub, core: viewer.core }, postId);
  if (!found) throw new Response("Not found", { status: 404 });
  return { viewer, ...found };
}

// What the front page lists for one viewer: everything published, their own
// drafts, and for an Admin everything waiting on approval.
export function listedBlogPostsWhere(userId: string, canApprove: boolean): Prisma.BlogPostWhereInput {
  return {
    OR: [
      { publishedAt: { not: null } },
      { authorId: userId, NOT: UNTOUCHED_DRAFT },
      ...(canApprove ? [{ submittedAt: { not: null } }] : []),
    ],
  };
}

export const BLOG_LISTING_ORDER: Prisma.BlogPostOrderByWithRelationInput[] = [
  { frontPageRank: { sort: "asc", nulls: "last" } },
  { publishedAt: "desc" },
  { updatedAt: "desc" },
];

export const BLOG_FEED_PAGE_SIZE = 24;

const BLOG_LISTING_SELECT = {
  id: true,
  title: true,
  excerpt: true,
  summary: true,
  coverImageUrl: true,
  customCoverUrl: true,
  visibility: true,
  publishedAt: true,
  submittedAt: true,
  frontPageRank: true,
  authorId: true,
  author: { select: { firstName: true, lastName: true } },
} satisfies Prisma.BlogPostSelect;

type BlogListingRow = Prisma.BlogPostGetPayload<{ select: typeof BLOG_LISTING_SELECT }>;

export async function toListedBlogPost(r: BlogListingRow, viewerId: string) {
  const listing = blogListing(r);
  return {
    id: r.id,
    title: r.title,
    excerpt: listing.excerpt,
    ...(await resolveStoryCover(listing.coverImageUrl)),
    isPublic: r.visibility === "Public",
    status: blogStatus(r),
    mine: r.authorId === viewerId,
    pinned: r.frontPageRank !== null,
    date: r.publishedAt ? formatDateShortInZone(r.publishedAt, APPLICATION_TZ) : null,
    author: fullName(r.author),
  };
}

export type ListedBlogPost = Awaited<ReturnType<typeof toListedBlogPost>>;

// Pinned posts lead in Core's order and are always all loaded. The rest of the
// published posts are keyset-paged on (publishedAt, id): publishedAt is non-null
// for every row here and, unlike updatedAt, a pin or an edit never moves a post.
export async function loadBlogFeedPage(viewerId: string, cursor: string | null) {
  const rows = await prisma.blogPost.findMany({
    where: {
      publishedAt: { not: null },
      frontPageRank: null,
      ...keysetAfter("publishedAt", decodeCursor(cursor)),
    },
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: BLOG_FEED_PAGE_SIZE + 1,
    select: BLOG_LISTING_SELECT,
  });
  const page = keysetPage(rows, BLOG_FEED_PAGE_SIZE, (r) => ({
    at: r.publishedAt!.toISOString(),
    id: r.id,
  }));
  return {
    items: await Promise.all(page.items.map((r) => toListedBlogPost(r, viewerId))),
    nextCursor: page.nextCursor,
  };
}

export async function loadBlogFrontPage(viewerId: string, canApprove: boolean) {
  const [pinned, unpublished, feed] = await Promise.all([
    prisma.blogPost.findMany({
      where: { publishedAt: { not: null }, frontPageRank: { not: null } },
      orderBy: BLOG_LISTING_ORDER,
      select: BLOG_LISTING_SELECT,
    }),
    prisma.blogPost.findMany({
      where: { publishedAt: null, ...listedBlogPostsWhere(viewerId, canApprove) },
      orderBy: BLOG_LISTING_ORDER,
      select: BLOG_LISTING_SELECT,
    }),
    loadBlogFeedPage(viewerId, null),
  ]);
  const [pinnedPosts, unpublishedPosts] = await Promise.all([
    Promise.all(pinned.map((r) => toListedBlogPost(r, viewerId))),
    Promise.all(unpublished.map((r) => toListedBlogPost(r, viewerId))),
  ]);
  return {
    published: [...pinnedPosts, ...feed.items],
    nextCursor: feed.nextCursor,
    toReview: unpublishedPosts.filter((p) => p.status === "review" && !p.mine),
    drafts: unpublishedPosts.filter((p) => p.mine),
  };
}

export type BlogStatus = "published" | "review" | "draft";

export function blogStatus(post: { publishedAt: Date | null; submittedAt: Date | null }): BlogStatus {
  if (post.publishedAt) return "published";
  return post.submittedAt ? "review" : "draft";
}

// An Admin approves a post for an audience; its author can't widen that after.
export function canChangeBlogAudience(
  post: { publishedAt: Date | null; submittedAt: Date | null },
  canApprove: boolean,
): boolean {
  return canApprove || blogStatus(post) === "draft";
}

type ReviewPost = {
  id: string;
  title: string;
  authorId: string;
  publishedAt: Date | null;
  submittedAt: Date | null;
  author: { firstName: string | null; lastName: string | null };
};

type BlogCtx = { request?: Request; tx?: EventTx };

export async function createBlogPost(
  args: { authorId: string; title: string; summary?: string | null; visibility?: "Internal" | "Public" } & BlogCtx,
): Promise<{ id: string }> {
  const { authorId, title, summary, visibility } = args;
  return withEventsTx(args.tx, async (db) => {
    const post = await db.blogPost.create({
      data: { title, authorId, ...(summary !== undefined && { summary }), ...(visibility && { visibility }) },
      select: { id: true },
    });
    await emit(db, {
      type: "blog_post.created",
      entityId: post.id,
      actor: memberActor(authorId),
      data: {},
      request: args.request,
    });
    return post;
  });
}

type BlogDetails = {
  title?: string;
  summary?: string | null;
  customCoverUrl?: string | null;
  visibility?: "Internal" | "Public";
};

export async function updateBlogPostDetails(
  postId: string,
  details: BlogDetails,
  actorId: string,
  ctx: BlogCtx = {},
): Promise<void> {
  const { visibility, ...rest } = details;
  await withEventsTx(ctx.tx, async (db) => {
    const before = await db.blogPost.findUnique({ where: { id: postId }, select: { visibility: true } });
    await db.blogPost.update({ where: { id: postId }, data: details });
    const fields = Object.keys(rest);
    if (fields.length > 0) {
      await emit(db, {
        type: "blog_post.updated",
        entityId: postId,
        actor: memberActor(actorId),
        data: { fields },
        request: ctx.request,
      });
    }
    if (visibility && before && before.visibility !== visibility) {
      await emit(db, {
        type: "blog_post.visibility_changed",
        entityId: postId,
        actor: memberActor(actorId),
        data: { visibility },
        auditMetadata: { from: before.visibility },
        request: ctx.request,
      });
    }
  });
}

/**
 * The Publish button, whoever presses it. An Admin's press publishes (which is
 * also how a post in review gets approved); anyone else's sends the draft to
 * the Admins. Returns where the post landed.
 */
export async function publishBlogPost(
  post: ReviewPost,
  actor: { id: string; canApprove: boolean },
  ctx: BlogCtx = {},
): Promise<BlogStatus> {
  if (post.publishedAt) return "published";
  const where = { id: post.id };
  const link = `/stories/${post.id}`;

  if (actor.canApprove) {
    await withEventsTx(ctx.tx, async (db) => {
      const updated = await db.blogPost.update({
        where,
        data: { publishedAt: new Date(), submittedAt: null },
        select: { visibility: true },
      });
      await emit(db, {
        type: "blog_post.published",
        entityId: post.id,
        actor: memberActor(actor.id),
        data: { visibility: updated.visibility },
        request: ctx.request,
      });
    });
    afterCommit(() => {
      if (post.authorId === actor.id) return;
      void notify({
        eventType: "blog.approved",
        createdByUserId: actor.id,
        message: { vars: { itemTitle: post.title }, link },
        recipients: [{ userId: post.authorId }],
      }).catch((err) => console.error(`blog ${post.id}: approval notify failed`, err));
    });
    return "published";
  }

  if (!post.submittedAt) {
    const admins = await adminRecipientIds(actor.id);
    await withEventsTx(ctx.tx, async (db) => {
      await db.blogPost.update({ where, data: { submittedAt: new Date() } });
      await emit(db, {
        type: "blog_post.submitted",
        entityId: post.id,
        actor: memberActor(actor.id),
        data: {},
        request: ctx.request,
      });
    });
    afterCommit(() => {
      void notify({
        eventType: "blog.submitted",
        createdByUserId: actor.id,
        message: { vars: { personName: fullName(post.author), itemTitle: post.title }, link },
        recipients: admins.map((userId) => ({ userId })),
      }).catch((err) => console.error(`blog ${post.id}: submit notify failed`, err));
    });
  }
  return "review";
}

/** Back to a draft: unpublishes, or withdraws a post from review. */
export async function unpublishBlogPost(postId: string, actorId: string, ctx: BlogCtx = {}): Promise<void> {
  await withEventsTx(ctx.tx, async (db) => {
    const before = await db.blogPost.findUnique({
      where: { id: postId },
      select: { publishedAt: true, submittedAt: true, frontPageRank: true },
    });
    await db.blogPost.update({
      where: { id: postId },
      // Only a published post holds a pin.
      data: { publishedAt: null, submittedAt: null, frontPageRank: null },
    });
    if (!before || (!before.publishedAt && !before.submittedAt && before.frontPageRank === null)) return;
    await emit(db, {
      type: "blog_post.unpublished",
      entityId: postId,
      actor: memberActor(actorId),
      data: {},
      request: ctx.request,
    });
  });
}

export async function deleteBlogPosts(postIds: string[], actorId: string, ctx: BlogCtx = {}): Promise<void> {
  for (let i = 0; i < postIds.length; i += MAX_EMIT_MANY) {
    const ids = postIds.slice(i, i + MAX_EMIT_MANY);
    await withEventsTx(ctx.tx, async (db) => {
      const removed = await db.blogPost.findMany({ where: { id: { in: ids } }, select: { id: true } });
      await db.collabDocument.deleteMany({ where: { name: { in: ids.map(blogPostRoomName) } } });
      await db.blogPost.deleteMany({ where: { id: { in: removed.map((p) => p.id) } } });
      await emitMany(
        db,
        removed.map((p) => ({
          type: "blog_post.deleted" as const,
          entityId: p.id,
          actor: memberActor(actorId),
          data: {},
          request: ctx.request,
        })),
      );
    });
  }
}

// A draft nobody wrote anything in: still "Untitled", with no body text, image
// or settings. Write reuses one instead of piling up empties, and the front
// page leaves it out of "Your drafts".
export const UNTOUCHED_DRAFT = {
  title: "Untitled",
  excerpt: "",
  coverImageUrl: null,
  customCoverUrl: null,
  summary: null,
  publishedAt: null,
  submittedAt: null,
} as const;

// ─── Pinning ─────────────────────────────────────────────────────────────────
// Pinned posts (frontPageRank set) lead the front page, lowest rank first; the rest
// follow newest first. Only a published post holds a pin. Every change is
// worked out here from the stored order, never from what a browser last saw.

async function emitPinChange(db: EventTx, postId: string, pinned: boolean, actorId: string, request?: Request) {
  await emit(db, {
    type: "blog_post.pin_changed",
    entityId: postId,
    actor: memberActor(actorId),
    data: { pinned },
    request,
  });
}

/** Pin a post to the very top: ahead of everything already pinned. */
export async function pinBlogPostToTop(postId: string, actorId: string, ctx: BlogCtx = {}): Promise<void> {
  const first = await prisma.blogPost.aggregate({ _min: { frontPageRank: true } });
  await withEventsTx(ctx.tx, async (db) => {
    const result = await db.blogPost.updateMany({
      where: { id: postId, publishedAt: { not: null } },
      data: { frontPageRank: (first._min.frontPageRank ?? 0) - 1 },
    });
    if (result.count > 0) await emitPinChange(db, postId, true, actorId, ctx.request);
  });
}

export async function unpinBlogPost(postId: string, actorId: string, ctx: BlogCtx = {}): Promise<void> {
  await withEventsTx(ctx.tx, async (db) => {
    const result = await db.blogPost.updateMany({
      where: { id: postId, frontPageRank: { not: null } },
      data: { frontPageRank: null },
    });
    if (result.count > 0) await emitPinChange(db, postId, false, actorId, ctx.request);
  });
}

/** Swap a pinned post with its pinned neighbour. A no-op at either end. */
export async function moveBlogPostPin(postId: string, by: -1 | 1, actorId: string, ctx: BlogCtx = {}): Promise<void> {
  const pinned = await prisma.blogPost.findMany({
    where: { frontPageRank: { not: null } },
    orderBy: { frontPageRank: "asc" },
    select: { id: true, frontPageRank: true },
  });
  const from = pinned.findIndex((p) => p.id === postId);
  const other = pinned[from + by];
  if (from === -1 || !other) return;
  await withEventsTx(ctx.tx, async (db) => {
    await db.blogPost.update({ where: { id: postId }, data: { frontPageRank: other.frontPageRank } });
    await db.blogPost.update({ where: { id: other.id }, data: { frontPageRank: pinned[from]!.frontPageRank } });
    await emitPinChange(db, postId, true, actorId, ctx.request);
    await emitPinChange(db, other.id, true, actorId, ctx.request);
  });
}
