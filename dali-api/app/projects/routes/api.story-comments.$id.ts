import type { Route } from "./+types/api.story-comments.$id";
import { prisma } from "~/lib/db.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { forbidden } from "~/lib/auth";
import { requireStoryEditAccess } from "../lib/story-access.server";
import {
  deleteStoryComment,
  shapeStoryComment,
  parseCommentBody,
  updateStoryComment,
} from "../lib/story-comments.server";

// PATCH  /api/story-comments/:id — body { body }; author only.
// DELETE /api/story-comments/:id — author only.
// Both also need edit access to the story's project.

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "PATCH" && request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const comment = await prisma.storyComment.findUnique({
    where: { id: params.id },
    select: { id: true, storyId: true, authorId: true },
  });
  if (!comment) {
    return withCors(request, Response.json({ error: "Comment not found" }, { status: 404 }));
  }
  const gate = await requireStoryEditAccess(request, comment.storyId);
  if (!gate.ok) return gate.response;
  if (comment.authorId !== gate.userId) return forbidden(request);

  if (request.method === "DELETE") {
    await deleteStoryComment({
      storyId: comment.storyId,
      projectId: gate.projectId,
      actorId: gate.userId,
      commentId: comment.id,
      request,
    });
    return withCors(request, Response.json({ ok: true }));
  }
  const parsed = parseCommentBody(await request.json().catch(() => null));
  if (!parsed.ok) return withCors(request, Response.json({ error: parsed.error }, { status: 400 }));
  const row = await updateStoryComment({
    storyId: comment.storyId,
    projectId: gate.projectId,
    actorId: gate.userId,
    commentId: comment.id,
    body: parsed.body,
    request,
  });
  return withCors(request, Response.json(await shapeStoryComment(row)));
}
