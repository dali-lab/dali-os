// MCP `list_comments` — fetch comment threads for a document or file.
// Permission mirrors api.comments.ts GET.

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { hydrateAuthors } from "~/lib/collabAuth.server";
import { requireBoardRead } from "../access";
import { keysetPage, keysetWindow, pageProps, type PageArgs } from "../../pagination";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };

const COMMENT_SELECT = {
  id: true,
  parentId: true,
  authorId: true,
  body: true,
  anchor: true,
  createdAt: true,
  versionId: true,
  updatedAt: true,
  reactions: {
    select: { userId: true, emoji: true, createdAt: true },
    orderBy: { createdAt: "asc" as const },
  },
};

export const LIST_COMMENTS_TOOL = {
  name: "list_comments",
  description:
    "List comment threads on a document (Page) or project file. With targetType story or epic, lists a user story's or epic's comments (flat, oldest first; same read access as its board). Pages by root comment, oldest first, and each root is followed by all of its replies. limit counts root comments. Pass page.nextCursor as cursor to read the next page until page.hasMore is false. Permissions: docs require view access; files require Core or project membership.",
  inputSchema: {
    type: "object" as const,
    properties: {
      targetType: {
        type: "string",
        enum: ["doc", "file", "story", "epic"],
        description:
          "The kind of target: 'doc' (Page), 'file' (ProjectFile), 'story' (UserStory) or 'epic' (Epic).",
      },
      targetId: { type: "string", minLength: 1, description: "ID of the target." },
      slideId: {
        type: "string",
        minLength: 1,
        description: "Slide decks only: return only the threads anchored to this slide (slide, element and text comments).",
      },
      ...pageProps(PAGE_LIMITS),
    },
    required: ["targetType", "targetId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type CommentTarget = "doc" | "file" | "story" | "epic";

type Input = PageArgs & { targetType: CommentTarget; targetId: string; slideId?: string };

export class ListCommentsError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ListCommentsError";
  }
}

async function canRead(
  callerId: string,
  targetType: CommentTarget,
  targetId: string,
): Promise<boolean> {
  if (targetType === "doc") {
    const access = await getPageAccess(callerId, targetId);
    return access.canComment;
  }
  if (await isCore(callerId)) return true;
  const file = await prisma.projectFile.findUnique({
    where: { id: targetId },
    select: { projectId: true },
  });
  if (!file || !file.projectId) return false;
  return isProjectMember(callerId, file.projectId);
}

const BOARD_COMMENT_SELECT = { id: true, authorId: true, body: true, createdAt: true } as const;

async function boardKind(targetType: "story" | "epic", targetId: string) {
  if (targetType === "story") {
    const story = await prisma.userStory.findUnique({
      where: { id: targetId },
      select: { id: true, epic: { select: { project: { select: { kind: true } } } } },
    });
    if (!story) throw new ListCommentsError("Story not found", 404);
    return story.epic.project.kind;
  }
  const epic = await prisma.epic.findUnique({
    where: { id: targetId },
    select: { id: true, project: { select: { kind: true } } },
  });
  if (!epic) throw new ListCommentsError("Epic not found", 404);
  return epic.project.kind;
}

async function listBoardComments(callerId: string, input: Input & { targetType: "story" | "epic" }) {
  await requireBoardRead(callerId, await boardKind(input.targetType, input.targetId));

  const window = keysetWindow(input, PAGE_LIMITS, [{ field: "createdAt", direction: "asc", type: "date" }], "asc");
  const query = { orderBy: window.orderBy, take: window.take, select: BOARD_COMMENT_SELECT };
  const [fetched, total] =
    input.targetType === "story"
      ? await Promise.all([
          prisma.storyComment.findMany({ where: { AND: [{ storyId: input.targetId }, window.where] }, ...query }),
          prisma.storyComment.count({ where: { storyId: input.targetId } }),
        ])
      : await Promise.all([
          prisma.epicComment.findMany({ where: { AND: [{ epicId: input.targetId }, window.where] }, ...query }),
          prisma.epicComment.count({ where: { epicId: input.targetId } }),
        ]);
  const { rows, page } = keysetPage(fetched, window, total);
  const authors = await hydrateAuthors([...new Set(rows.map((r) => r.authorId))]);
  const nameById = new Map(authors.map((a) => [a.id, a.name]));
  return {
    page,
    comments: rows.map((r) => ({
      id: r.id,
      author: nameById.get(r.authorId) ?? "Unknown",
      authorId: r.authorId,
      body: r.body,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function runListComments(callerId: string, input: Input) {
  if (input.targetType === "story" || input.targetType === "epic") {
    return listBoardComments(callerId, { ...input, targetType: input.targetType });
  }
  if (!(await canRead(callerId, input.targetType, input.targetId))) {
    throw new ListCommentsError("Forbidden", 403);
  }

  const rootWhere = {
    targetType: input.targetType,
    targetId: input.targetId,
    parentId: null,
    ...(input.slideId ? { anchor: { path: ["slideId"], equals: input.slideId } } : {}),
  };
  const window = keysetWindow(input, PAGE_LIMITS, [{ field: "createdAt", direction: "asc", type: "date" }], "asc");
  const [fetchedRoots, total] = await Promise.all([
    prisma.docComment.findMany({
      where: { AND: [rootWhere, window.where] },
      orderBy: window.orderBy,
      take: window.take,
      select: COMMENT_SELECT,
    }),
    prisma.docComment.count({ where: rootWhere }),
  ]);
  const { rows: roots, page } = keysetPage(fetchedRoots, window, total);
  const replies = roots.length
    ? await prisma.docComment.findMany({
        where: { parentId: { in: roots.map((r) => r.id) } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: COMMENT_SELECT,
      })
    : [];
  const repliesByRoot = new Map<string, typeof replies>();
  for (const reply of replies) {
    const siblings = repliesByRoot.get(reply.parentId as string) ?? [];
    siblings.push(reply);
    repliesByRoot.set(reply.parentId as string, siblings);
  }
  const rows = roots.flatMap((root) => [root, ...(repliesByRoot.get(root.id) ?? [])]);

  const authors = await hydrateAuthors([...new Set(rows.map((r) => r.authorId))]);
  const nameById = new Map(authors.map((a) => [a.id, a.name]));
  const photoById = new Map(authors.map((a) => [a.id, a.photoUrl]));

  const comments = rows.map((r) => ({
    id: r.id,
    parentId: r.parentId,
    author: nameById.get(r.authorId) ?? "Unknown",
    authorId: r.authorId,
    authorPhotoUrl: photoById.get(r.authorId) ?? null,
    body: r.body,
    anchor: r.anchor as Record<string, unknown> | null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    versionId: r.versionId,
    reactions: r.reactions,
  }));

  return { page, comments };
}
