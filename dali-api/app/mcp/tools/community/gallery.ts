// MCP Community gallery tools: the same feed, post page and writes as
// /community/gallery, through the web's own loaders and applyGalleryIntent.
// Posting is two steps because the bytes go straight to S3: create_gallery_upload
// presigns the original (and the optional display copy and tile, which the
// browser composer makes with a canvas and an agent makes itself), then
// manage_gallery_post create records the post.

import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { getUserRoles, isLabMemberOrAlum } from "~/lib/roles";
import { getUploadPost, headObject, isS3Configured } from "~/lib/s3.server";
import { fileMatchesAccept, uploadCapForKey } from "~/lib/file-validation";
import { loadAlbumsGrid } from "~/community/lib/gallery-albums.server";
import {
  applyGalleryIntent,
  galleryDownloadUrl,
  loadGalleryPage,
  loadGalleryPost,
  loadSimilarPosts,
  visibleTo,
  type GalleryTileData,
  type GalleryViewer,
} from "~/community/lib/gallery.server";
import {
  GALLERY_ACCEPT,
  GALLERY_ALBUM_TITLE_MAX,
  GALLERY_CAPTION_MAX,
  GALLERY_COMMENT_MAX,
  GALLERY_DISPLAY_MAX,
  GALLERY_EMOJI,
  GALLERY_MAX_PHOTOS,
  GALLERY_THUMB_WIDTH,
  galleryKeyPrefix,
  galleryOriginalKeyPrefix,
  parseTakenAt,
} from "~/community/lib/gallery";
import type { McpCtx } from "../../registry";
import {
  McpError,
  McpForbiddenError,
  McpInvalidError,
  McpNotFoundError,
  requireForAction,
} from "../../errors";
import { curlCommand } from "../presigned-upload";

/** Placeholder colour for a post whose caller didn't measure one. */
const DEFAULT_COLOR = "#808080";

export const LIST_GALLERY_POSTS_DEF = {
  name: "list_gallery_posts",
  description:
    "Page through the Community gallery feed as the web feed shows it, most recently taken first (takenAt, else when posted): 40 posts a page with a nextCursor for the next one. Filter to your own posts (show 'mine'), to one person's (byUserId), or by words in the caption or the poster's name, or by what is in the photo (query, when search by content is on). imageUrl is the feed-sized copy; use get_gallery_post for the full-size image, the original and comments.",
  inputSchema: {
    type: "object" as const,
    properties: {
      show: { type: "string", enum: ["all", "mine"] },
      byUserId: { type: "string", minLength: 1 },
      query: { type: "string", maxLength: 100 },
      cursor: { type: "string", minLength: 1, description: "nextCursor from the previous page." },
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

export const FIND_SIMILAR_GALLERY_POSTS_DEF = {
  name: "find_similar_gallery_posts",
  description:
    "Photos that look like one Community gallery post, as the post page's \"More like this\" shows them, plus the strip of other photos from its album or upload set. Returns up to 40 similar posts; before the photo has been processed they are the newest posts instead (matched is false). imageUrl is the feed-sized copy.",
  inputSchema: {
    type: "object" as const,
    properties: { postId: { type: "string", minLength: 1 } },
    required: ["postId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

export const LIST_GALLERY_ALBUMS_DEF = {
  name: "list_gallery_albums",
  description:
    "Page through Community gallery albums, newest first (by the date of their first photo), 24 a page with a nextCursor for the next one. Each album has its title, how many photos you can see, its date and a cover imageUrl. Pass an album's id as albumId to manage_gallery_post create, or to manage_gallery_album.",
  inputSchema: {
    type: "object" as const,
    properties: {
      cursor: { type: "string", minLength: 1, description: "nextCursor from the previous page." },
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

export const GET_GALLERY_POST_DEF = {
  name: "get_gallery_post",
  description:
    "One Community gallery post: caption, poster, reactions and comments. imageUrl is the copy the post page shows (at most 2048px); originalUrl downloads the untouched original. Links expire within the hour.",
  inputSchema: {
    type: "object" as const,
    properties: { postId: { type: "string", minLength: 1 } },
    required: ["postId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

const uploadFileSchema = (description: string) => ({
  type: "object" as const,
  description,
  properties: {
    fileName: { type: "string", minLength: 1, maxLength: 200 },
    contentType: { type: "string", enum: GALLERY_ACCEPT.split(",") },
  },
  required: ["fileName", "contentType"],
  additionalProperties: false,
});

export const CREATE_GALLERY_UPLOAD_DEF = {
  name: "create_gallery_upload",
  description: `Start posting one photo to the Community gallery. Returns a presigned S3 POST and a curl command for each file you name: the original (PNG, JPEG, WebP or GIF, up to 50 MB, kept untouched for download and print) and, as the web composer makes them, an optional display copy at most ${GALLERY_DISPLAY_MAX}px on its long side for the post page and an optional tile ${GALLERY_THUMB_WIDTH}px wide for the feed. Make the copies yourself (e.g. \`sips -Z ${GALLERY_DISPLAY_MAX}\` and \`sips --resampleWidth ${GALLERY_THUMB_WIDTH}\` on macOS) when the original is larger; without them the feed and post page load the original. Run each curl (expect HTTP 204), then call manage_gallery_post action 'create' with the returned keys and the original's pixel width and height. Links expire after 15 minutes.`,
  inputSchema: {
    type: "object" as const,
    properties: {
      original: uploadFileSchema("The photo as taken."),
      display: uploadFileSchema(`A copy at most ${GALLERY_DISPLAY_MAX}px on its long side.`),
      thumb: uploadFileSchema(`A copy ${GALLERY_THUMB_WIDTH}px wide.`),
    },
    required: ["original"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

const GALLERY_ACTIONS = [
  "create",
  "delete",
  "react",
  "comment",
  "delete_comment",
  "report",
] as const;
type GalleryAction = (typeof GALLERY_ACTIONS)[number];

export const MANAGE_GALLERY_POST_DEF = {
  name: "manage_gallery_post",
  description: `Write to the Community gallery, as the web does. Actions: 'create' (posts: up to ${GALLERY_MAX_PHOTOS}, one per photo, with the keys create_gallery_upload returned; albumId puts them in an album); 'delete' (your own post); 'react' (toggle one of ${GALLERY_EMOJI.join(" ")}, notifies the poster); 'comment' (body, @handles mention people); 'delete_comment' (yours, or any as Core); 'report' (someone else's post; two reports hide it). Hiding and restoring are in moderate_gallery_post.`,
  inputSchema: {
    type: "object" as const,
    properties: {
      action: { type: "string", enum: [...GALLERY_ACTIONS] },
      postId: { type: "string", minLength: 1 },
      albumId: { type: "string", minLength: 1, description: "With action 'create': put the new posts in this album." },
      posts: {
        type: "array",
        minItems: 1,
        maxItems: GALLERY_MAX_PHOTOS,
        items: {
          type: "object",
          properties: {
            imageKey: { type: "string", minLength: 1, description: "The original's key." },
            displayKey: { type: "string", minLength: 1 },
            thumbKey: { type: "string", minLength: 1 },
            width: { type: "integer", minimum: 1, description: "The original's width in pixels." },
            height: { type: "integer", minimum: 1, description: "The original's height in pixels." },
            color: {
              type: "string",
              description: "The photo's average colour as #rrggbb, painted while it loads. Defaults to grey.",
            },
            caption: { type: "string", maxLength: GALLERY_CAPTION_MAX },
            takenAt: {
              type: "string",
              description:
                "When the photo was taken, as ISO 8601. Read it from the file's EXIF DateTimeOriginal (e.g. `mdls -name kMDItemContentCreationDate` or `exiftool -DateTimeOriginal`). The feed sorts by it; without it the post sorts by when it was posted.",
            },
          },
          required: ["imageKey", "width", "height"],
          additionalProperties: false,
        },
      },
      emoji: { type: "string", enum: [...GALLERY_EMOJI] },
      body: { type: "string", minLength: 1, maxLength: GALLERY_COMMENT_MAX },
      commentId: { type: "string", minLength: 1 },
      reason: { type: "string", maxLength: 500 },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

const ALBUM_ACTIONS = ["create", "rename", "set_cover", "delete", "add_post", "remove_post"] as const;
type AlbumAction = (typeof ALBUM_ACTIONS)[number];

export const MANAGE_GALLERY_ALBUM_DEF = {
  name: "manage_gallery_album",
  description: `Manage Community gallery albums, as the web does. Actions: 'create' (title, 1 to ${GALLERY_ALBUM_TITLE_MAX} characters; an existing album with the same title is reused; anyone); 'rename' (albumId, title) and 'set_cover' (albumId, postId from the album) and 'delete' (albumId; the photos stay in the gallery), for the album's creator or Core; 'add_post' (albumId, postId, your own post) and 'remove_post' (postId; your own post, or any as the album's creator or Core).`,
  inputSchema: {
    type: "object" as const,
    properties: {
      action: { type: "string", enum: [...ALBUM_ACTIONS] },
      albumId: { type: "string", minLength: 1 },
      postId: { type: "string", minLength: 1 },
      title: { type: "string", minLength: 1, maxLength: GALLERY_ALBUM_TITLE_MAX },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

export const MODERATE_GALLERY_POST_DEF = {
  name: "moderate_gallery_post",
  description:
    "Hide a Community gallery post from the feed, or restore a hidden one (Core only). Restoring clears the post's reports.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: { type: "string", enum: ["hide", "restore"] },
      postId: { type: "string", minLength: 1 },
    },
    required: ["action", "postId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

// The web route's gate: members and alumni.
export async function galleryViewerFor(ctx: McpCtx): Promise<GalleryViewer> {
  const { id } = ctx.user;
  if (!(await isLabMemberOrAlum(id, ctx.request))) throw new McpForbiddenError();
  const roles = await getUserRoles(id, ctx.request);
  return { id, core: roles.isCore, name: fullName(ctx.user) || ctx.user.daliEmail || "" };
}

function author(a: GalleryTileData["author"]) {
  return { id: a.id, name: a.name, classYear: a.classYear };
}

function tile(t: GalleryTileData) {
  return {
    id: t.id,
    caption: t.caption,
    imageUrl: t.imageUrl,
    width: t.width,
    height: t.height,
    author: author(t.author),
    reactions: t.reactions,
    commentCount: t.commentCount,
    albumId: t.albumId,
    albumTitle: t.albumTitle,
    hidden: t.hidden,
    mine: t.mine,
    createdAt: t.createdAt,
    takenAt: t.takenAt,
  };
}

export async function runListGalleryPosts(
  ctx: McpCtx,
  args: { show?: "all" | "mine"; byUserId?: string; query?: string; cursor?: string },
) {
  const viewer = await galleryViewerFor(ctx);
  const page = await loadGalleryPage(viewer, {
    by: args.show === "mine" ? viewer.id : (args.byUserId ?? null),
    q: (args.query ?? "").trim(),
    cursor: args.cursor ?? null,
  });
  return { posts: page.posts.map(tile), nextCursor: page.nextCursor };
}

export async function runFindSimilarGalleryPosts(ctx: McpCtx, args: { postId: string }) {
  const viewer = await galleryViewerFor(ctx);
  const result = await loadSimilarPosts(viewer, args.postId);
  if (!result) throw new McpNotFoundError("Post not found");
  return {
    matched: result.matched,
    strip: result.strip
      ? {
          kind: result.strip.kind,
          ...(result.strip.kind === "album" ? { albumId: result.strip.albumId, title: result.strip.title } : {}),
          posts: result.strip.posts.map(tile),
        }
      : null,
    posts: result.similar.map(tile),
  };
}

export async function runListGalleryAlbums(ctx: McpCtx, args: { cursor?: string }) {
  const viewer = await galleryViewerFor(ctx);
  const page = await loadAlbumsGrid(viewer, args.cursor ?? null);
  return {
    albums: page.albums.map((a) => ({
      id: a.id,
      title: a.title,
      count: a.count,
      date: a.date,
      imageUrl: a.imageUrl,
    })),
    nextCursor: page.nextCursor,
  };
}

export async function runGetGalleryPost(ctx: McpCtx, args: { postId: string }) {
  const viewer = await galleryViewerFor(ctx);
  const [post, originalUrl] = await Promise.all([
    loadGalleryPost(viewer, args.postId),
    galleryDownloadUrl(viewer, args.postId),
  ]);
  if (!post) throw new McpNotFoundError("Post not found");
  return {
    ...tile(post),
    imageUrl: post.fullImageUrl,
    originalUrl,
    ...(viewer.core ? { reportCount: post.reportCount } : {}),
    reportedByMe: post.reportedByMe,
    comments: post.comments.map((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.createdAt,
      author: author(c.author),
      canDelete: c.canDelete,
    })),
  };
}

type UploadFile = { fileName: string; contentType: string };

async function presign(prefix: string, file: UploadFile) {
  const contentType = file.contentType.trim().toLowerCase();
  const safeName = file.fileName.trim().replace(/[^A-Za-z0-9._-]/g, "_");
  if (!safeName || !fileMatchesAccept(safeName, contentType, GALLERY_ACCEPT)) {
    throw new McpInvalidError("Only PNG, JPEG, WebP or GIF photos can be posted");
  }
  const key = `uploads/${prefix}/${crypto.randomUUID()}-${safeName}`;
  const cap = uploadCapForKey(key);
  const { url, fields } = await getUploadPost(key, contentType, {
    maxBytes: cap.maxBytes,
    expiresIn: cap.expiresIn,
  });
  return {
    key,
    uploadUrl: url,
    fields,
    maxBytes: cap.maxBytes,
    curl: curlCommand(url, fields, safeName),
  };
}

export async function runCreateGalleryUpload(
  ctx: McpCtx,
  args: { original: UploadFile; display?: UploadFile; thumb?: UploadFile },
) {
  const viewer = await galleryViewerFor(ctx);
  if (!isS3Configured()) {
    throw new McpInvalidError("File storage is not configured in this environment");
  }
  const copies = galleryKeyPrefix(viewer.id);
  const [original, display, thumb] = await Promise.all([
    presign(galleryOriginalKeyPrefix(viewer.id), args.original),
    args.display ? presign(copies, args.display) : null,
    args.thumb ? presign(copies, args.thumb) : null,
  ]);
  return {
    original,
    ...(display ? { display } : {}),
    ...(thumb ? { thumb } : {}),
    next: "Replace /path/to/… with each local file and run its curl (a final line of HTTP 204 means stored). Then call manage_gallery_post with action 'create' and posts: [{ imageKey: original.key, displayKey, thumbKey, width, height, caption, takenAt }].",
  };
}

type NewPostArg = {
  imageKey: string;
  displayKey?: string;
  thumbKey?: string;
  width: number;
  height: number;
  color?: string;
  caption?: string;
  takenAt?: string;
};

type ModerateArgs = { action: "hide" | "restore"; postId: string };

type ManageArgs = {
  action: GalleryAction;
  postId?: string;
  albumId?: string;
  posts?: NewPostArg[];
  emoji?: string;
  body?: string;
  commentId?: string;
  reason?: string;
};

const REQUIRED: Record<GalleryAction, string[]> = {
  create: ["posts"],
  delete: ["postId"],
  react: ["postId", "emoji"],
  comment: ["postId", "body"],
  delete_comment: ["commentId"],
  report: ["postId"],
};

// The web's delete intents succeed quietly when nothing matches; an agent
// needs to hear that the post or comment wasn't there or wasn't theirs.
async function checkTarget(viewer: GalleryViewer, args: { action: string; postId?: string; commentId?: string }) {
  if (args.action === "delete_comment") {
    const comment = await prisma.galleryComment.findFirst({
      where: { id: args.commentId, post: visibleTo(viewer) },
      select: { authorId: true },
    });
    if (!comment) throw new McpNotFoundError("Comment not found");
    if (!viewer.core && comment.authorId !== viewer.id) {
      throw new McpForbiddenError("You can only delete your own comments");
    }
    return;
  }
  if (args.action === "create") return;
  const post = await prisma.galleryPost.findFirst({
    where: { AND: [{ id: args.postId }, visibleTo(viewer)] },
    select: { authorId: true },
  });
  if (!post) throw new McpNotFoundError("Post not found");
  if (args.action === "delete" && post.authorId !== viewer.id) {
    throw new McpForbiddenError("You can only delete your own posts");
  }
}

// The composer only names keys it just uploaded; an agent may name one whose
// curl never ran, and a post without its image would be a blank tile.
async function checkUploaded(posts: NewPostArg[]) {
  if (!isS3Configured()) return;
  for (const p of posts) {
    if (!(await headObject(p.imageKey))) {
      throw new McpNotFoundError(
        `Nothing has been uploaded at ${p.imageKey}. Run its curl from create_gallery_upload first (HTTP 204).`,
      );
    }
  }
}

export async function runManageGalleryPost(ctx: McpCtx, args: ManageArgs) {
  requireForAction(args.action, args as Record<string, unknown>, REQUIRED);
  const viewer = await galleryViewerFor(ctx);
  await checkTarget(viewer, args);

  const fields: Record<string, string> = {
    intent: args.action === "delete_comment" ? "delete-comment" : args.action,
    postId: args.postId ?? "",
    emoji: args.emoji ?? "",
    body: args.body ?? "",
    commentId: args.commentId ?? "",
    reason: args.reason ?? "",
    albumId: args.action === "create" ? (args.albumId ?? "") : "",
  };
  if (args.posts) {
    for (const p of args.posts) {
      if (parseTakenAt(p.takenAt) === undefined) {
        throw new McpInvalidError(`takenAt "${p.takenAt}" isn't a date between 1900 and today.`);
      }
    }
    await checkUploaded(args.posts);
    fields.posts = JSON.stringify(
      args.posts.map((p) => ({ ...p, color: p.color ?? DEFAULT_COLOR })),
    );
  }

  const result = await applyGalleryIntent(ctx.request, viewer, fields);
  if (!result.ok) {
    throw new McpError(
      result.error ?? (result.status === 403 ? "Forbidden" : "That change could not be made"),
      result.status,
    );
  }
  if (args.action !== "create" || !args.posts) return { ok: true };

  const created = await prisma.galleryPost.findMany({
    where: { authorId: viewer.id, imageKey: { in: args.posts.map((p) => p.imageKey) } },
    select: { id: true, imageKey: true },
  });
  const ids = new Map(created.map((p) => [p.imageKey, p.id]));
  return {
    ok: true,
    posts: args.posts.map((p) => ({
      id: ids.get(p.imageKey) ?? null,
      link: ids.has(p.imageKey) ? `/community/gallery/${ids.get(p.imageKey)}` : null,
    })),
  };
}

export async function runModerateGalleryPost(ctx: McpCtx, args: ModerateArgs) {
  requireForAction(args.action, args as Record<string, unknown>, { hide: ["postId"], restore: ["postId"] });
  const viewer = await galleryViewerFor(ctx);
  if (!viewer.core) throw new McpForbiddenError("Only Core members can moderate gallery posts");
  await checkTarget(viewer, args);
  const result = await applyGalleryIntent(ctx.request, viewer, { intent: args.action, postId: args.postId });
  if (!result.ok) {
    throw new McpError(result.error ?? "That change could not be made", result.status);
  }
  return { ok: true };
}

type ManageAlbumArgs = { action: AlbumAction; albumId?: string; postId?: string; title?: string };

const ALBUM_REQUIRED: Record<AlbumAction, string[]> = {
  create: ["title"],
  rename: ["albumId", "title"],
  set_cover: ["albumId", "postId"],
  delete: ["albumId"],
  add_post: ["albumId", "postId"],
  remove_post: ["postId"],
};

const ALBUM_INTENT: Record<AlbumAction, string> = {
  create: "album-create",
  rename: "album-rename",
  set_cover: "album-cover",
  delete: "album-delete",
  add_post: "move-to-album",
  remove_post: "move-to-album",
};

export async function runManageGalleryAlbum(ctx: McpCtx, args: ManageAlbumArgs) {
  requireForAction(args.action, args as Record<string, unknown>, ALBUM_REQUIRED);
  const viewer = await galleryViewerFor(ctx);
  const result = await applyGalleryIntent(ctx.request, viewer, {
    intent: ALBUM_INTENT[args.action],
    albumId: args.action === "remove_post" ? "" : (args.albumId ?? ""),
    postId: args.postId ?? "",
    title: args.title ?? "",
  });
  if (!result.ok) {
    const fallback = result.status === 403 ? "You can't change this album" : "That change could not be made";
    throw result.status === 404
      ? new McpNotFoundError(result.error ?? "Album or post not found")
      : new McpError(result.error ?? fallback, result.status);
  }
  return { ok: true, ...(result.albumId ? { albumId: result.albumId } : {}) };
}
