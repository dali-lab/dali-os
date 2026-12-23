import type { Route } from "./+types/api.epic-comments.$id";
import { prisma } from "~/lib/db.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { forbidden } from "~/lib/auth";
import { requireEpicEditAccess } from "../lib/epic-access.server";
import {
  deleteEpicComment,
  parseCommentBody,
  shapeEpicComment,
  updateEpicComment,
} from "../lib/epic-comments.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "PATCH" && request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const comment = await prisma.epicComment.findUnique({
    where: { id: params.id },
    select: { id: true, epicId: true, authorId: true },
  });
  if (!comment) {
    return withCors(request, Response.json({ error: "Comment not found" }, { status: 404 }));
  }
  const gate = await requireEpicEditAccess(request, comment.epicId);
  if (!gate.ok) return gate.response;
  if (comment.authorId !== gate.userId) return forbidden(request);

  const ctx = { epicId: comment.epicId, projectId: gate.projectId, actorId: gate.userId, commentId: comment.id, request };
  if (request.method === "DELETE") {
    await deleteEpicComment(ctx);
    return withCors(request, Response.json({ ok: true }));
  }
  const parsed = parseCommentBody(await request.json().catch(() => null));
  if (!parsed.ok) return withCors(request, Response.json({ error: parsed.error }, { status: 400 }));
  const row = await updateEpicComment({ ...ctx, body: parsed.body });
  return withCors(request, Response.json(await shapeEpicComment(row)));
}
