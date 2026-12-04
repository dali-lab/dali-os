// MCP `manage_comment` — faceted tool for comment CRUD + reactions.
// Actions: create · edit · react · unreact · delete. Comments carry no
// open/resolved state, so there is nothing to mark done.

import { prisma } from "~/lib/db.server";
import { getServicePolicy, isCore, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { addReaction, commentReactionStore } from "~/lib/reactions.server";
import { publishCommentChange } from "~/lib/comment-events.server";
import { requireForAction } from "~/mcp/registry";
import { commentAnchorSchema } from "~/lib/slide-comments";
import { createDocComment, CommentCreateError } from "~/lib/doc-comments.server";
import { keepMentionChips, type BodySegment } from "~/lib/comment-body";
import type { McpCtx, McpTool } from "~/mcp/registry";

export const MANAGE_COMMENT_TOOL_DEF = {
  name: "manage_comment",
  description:
    "Create, edit, react, unreact, or delete a comment on a document (Page), project file, or page-doc. Permissions mirror the web: creating/reacting requires comment access; editing is author-only; deleting a file comment requires Core.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "edit", "react", "unreact", "delete"],
      },
      // For create
      targetType: {
        type: "string",
        enum: ["doc", "file", "pagedoc"],
        description: "Required for 'create'.",
      },
      targetId: { type: "string", description: "Required for 'create'." },
      body: { type: "string", maxLength: 5000, description: "Required for 'create' and 'edit'." },
      parentId: { type: "string", description: "For 'create': reply to an existing comment." },
      anchor: {
        type: "object",
        properties: {
          from: { type: "string" },
          to: { type: "string" },
          kind: { type: "string", enum: ["slide", "blocknote"] },
          slideId: { type: "string" },
          elementId: { type: "string" },
          x: { type: "number", minimum: 0, maximum: 1 },
          y: { type: "number", minimum: 0, maximum: 1 },
        },
        description:
          "For 'create' on doc targets: an inline marker ({kind: 'blocknote'}), or on a slide deck a pin ({kind: 'slide', slideId, elementId?, x?, y?} with x and y as 0-1 fractions of the slide).",
      },
      versionId: { type: "string", description: "For 'create' on file targets: pin to a file version." },
      // For edit/react/unreact/delete
      commentId: { type: "string", description: "Required for all actions except 'create'." },
      emoji: { type: "string", maxLength: 64, description: "Required for 'react'/'unreact'." },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type CommentTarget = "doc" | "file" | "pagedoc";

export class ManageCommentError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ManageCommentError";
  }
}

const ACTION_REQUIRED: Record<string, string[]> = {
  create: ["targetType", "targetId", "body"],
  edit: ["commentId", "body"],
  react: ["commentId", "emoji"],
  unreact: ["commentId", "emoji"],
  delete: ["commentId"],
};

type ManageCommentInput = {
  action: "create" | "edit" | "react" | "unreact" | "delete";
  targetType?: CommentTarget;
  targetId?: string;
  body?: string;
  parentId?: string;
  anchor?: Record<string, unknown>;
  versionId?: string;
  commentId?: string;
  emoji?: string;
};

async function canCommentOnTarget(callerId: string, targetType: CommentTarget, targetId: string): Promise<boolean> {
  if (targetType === "pagedoc") return isLabMemberOrAlum(callerId);
  if (targetType === "doc") {
    const access = await getPageAccess(callerId, targetId);
    return access.canComment;
  }
  // file: Core or project member
  if (await isCore(callerId)) return true;
  const file = await prisma.projectFile.findUnique({ where: { id: targetId }, select: { projectId: true } });
  if (!file || !file.projectId) return false;
  return isProjectMember(callerId, file.projectId);
}

async function withinServiceProject(callerId: string, targetType: string, targetId: string): Promise<boolean> {
  const service = await getServicePolicy(callerId);
  if (!service) return true;
  if (service.policy !== "project" || !service.projectId) return false;
  if (targetType === "doc") {
    const page = await prisma.page.findUnique({ where: { id: targetId }, select: { workspaceType: true, workspaceId: true } });
    return page?.workspaceType === "Project" && page.workspaceId === service.projectId;
  }
  if (targetType === "file") {
    const file = await prisma.projectFile.findUnique({ where: { id: targetId }, select: { projectId: true } });
    return file?.projectId === service.projectId;
  }
  return false;
}

async function requireComment(commentId: string) {
  const comment = await prisma.docComment.findUnique({
    where: { id: commentId },
    select: { id: true, authorId: true, targetType: true, targetId: true, parentId: true, bodyJson: true },
  });
  if (!comment) throw new ManageCommentError("Comment not found", 404);
  return comment;
}

export async function runManageComment(callerId: string, input: ManageCommentInput) {
  requireForAction(input.action, input as Record<string, unknown>, ACTION_REQUIRED);

  if (input.action === "create") {
    const targetType = input.targetType!;
    const targetId = input.targetId!;
    const body = input.body!.trim();
    if (!body) throw new ManageCommentError("Body is required", 400);
    if (body.length > 5000) throw new ManageCommentError("Body too long", 400);

    if (!(await withinServiceProject(callerId, targetType, targetId)) || !(await canCommentOnTarget(callerId, targetType, targetId))) {
      throw new ManageCommentError("Forbidden", 403);
    }

    const parsedAnchor = commentAnchorSchema.safeParse(targetType === "doc" ? (input.anchor ?? null) : null);
    if (!parsedAnchor.success) throw new ManageCommentError("Invalid anchor", 400);

    try {
      return await createDocComment({
        targetType,
        targetId,
        parentId: input.parentId,
        authorId: callerId,
        body,
        anchor: parsedAnchor.data,
        versionId: input.versionId,
      });
    } catch (err) {
      if (err instanceof CommentCreateError) throw new ManageCommentError(err.message, err.status);
      throw err;
    }
  }

  const comment = await requireComment(input.commentId!);
  const isAuthor = comment.authorId === callerId;
  const core = await isCore(callerId);

  if (input.action === "edit") {
    if (!isAuthor) throw new ManageCommentError("Only the comment author can edit it", 403);
    const body = input.body!.trim();
    if (!body) throw new ManageCommentError("Body is required", 400);
    const prevSegments = Array.isArray(comment.bodyJson) ? (comment.bodyJson as BodySegment[]) : [];
    await prisma.docComment.update({
      where: { id: comment.id },
      data: { body, ...(prevSegments.length > 0 ? { bodyJson: keepMentionChips(body, prevSegments) } : {}) },
    });
    if (comment.targetType === "doc") publishCommentChange(comment.targetId);
    return { ok: true };
  }

  if (input.action === "delete") {
    const canDelete = comment.targetType === "file" ? core : core || isAuthor;
    if (!canDelete) throw new ManageCommentError("Forbidden", 403);
    await prisma.docComment.delete({ where: { id: comment.id } });
    if (comment.targetType === "doc") publishCommentChange(comment.targetId);
    return { ok: true };
  }

  if (input.action === "react" || input.action === "unreact") {
    const emoji = input.emoji!.trim();
    if (!emoji) throw new ManageCommentError("Emoji is required", 400);
    if (!(await withinServiceProject(callerId, comment.targetType, comment.targetId))) throw new ManageCommentError("Forbidden", 403);
    if (comment.targetType === "doc") {
      const access = await getPageAccess(callerId, comment.targetId);
      if (!access.canComment) throw new ManageCommentError("Forbidden", 403);
    }
    if (input.action === "react") {
      const refused = await addReaction(commentReactionStore(comment.id, callerId, emoji), emoji);
      if (refused) throw new ManageCommentError("Reaction not allowed", refused);
    } else {
      await commentReactionStore(comment.id, callerId, emoji).remove();
    }
    if (comment.targetType === "doc") publishCommentChange(comment.targetId);
    return { ok: true };
  }

  throw new ManageCommentError(`Unknown action: ${input.action}`, 400);
}

export const MANAGE_COMMENT: McpTool = {
  def: MANAGE_COMMENT_TOOL_DEF,
  run: (ctx: McpCtx, args) =>
    runManageComment(ctx.user.id, args as unknown as ManageCommentInput),
};
