import type { Route } from "./+types/api.stories.$id.comments";
import { prisma } from "~/lib/db.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { requireStoryEditAccess } from "../lib/story-access.server";
import {
  createStoryComment,
  shapeStoryComment,
  STORY_COMMENT_SELECT,
  parseCommentBody,
} from "../lib/story-comments.server";

// GET  /api/stories/:id/comments — comments, oldest first.
// POST /api/stories/:id/comments — body { body }. Same access as story editing.

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireStoryEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;
  const rows = await prisma.storyComment.findMany({
    where: { storyId: gate.storyId },
    orderBy: { createdAt: "asc" },
    select: STORY_COMMENT_SELECT,
  });
  return withCors(request, Response.json({ comments: await Promise.all(rows.map(shapeStoryComment)) }));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireStoryEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  const parsed = parseCommentBody(await request.json().catch(() => null));
  if (!parsed.ok) return withCors(request, Response.json({ error: parsed.error }, { status: 400 }));

  const row = await createStoryComment({
    storyId: gate.storyId,
    projectId: gate.projectId,
    actorId: gate.userId,
    body: parsed.body,
    request,
  });
  return withCors(request, Response.json(await shapeStoryComment(row)));
}
