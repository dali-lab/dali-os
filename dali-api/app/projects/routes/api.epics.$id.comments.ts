import type { Route } from "./+types/api.epics.$id.comments";
import { prisma } from "~/lib/db.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { requireEpicEditAccess, requireEpicReadAccess } from "../lib/epic-access.server";
import {
  createEpicComment,
  EPIC_COMMENT_SELECT,
  parseCommentBody,
  shapeEpicComment,
} from "../lib/epic-comments.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireEpicReadAccess(request, params.id!);
  if (!gate.ok) return gate.response;
  const rows = await prisma.epicComment.findMany({
    where: { epicId: gate.epicId },
    orderBy: { createdAt: "asc" },
    select: EPIC_COMMENT_SELECT,
  });
  return withCors(request, Response.json({ comments: await Promise.all(rows.map(shapeEpicComment)) }));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireEpicEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  const parsed = parseCommentBody(await request.json().catch(() => null));
  if (!parsed.ok) return withCors(request, Response.json({ error: parsed.error }, { status: 400 }));

  const row = await createEpicComment({
    epicId: gate.epicId,
    projectId: gate.projectId,
    actorId: gate.userId,
    body: parsed.body,
    request,
  });
  return withCors(request, Response.json(await shapeEpicComment(row)));
}
