import type { Route } from "./+types/api.epics.$id.stories.reorder";
import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { ReorderMismatchError, reorderStories } from "../lib/stories.server";

function isBody(x: unknown): x is { ids: string[] } {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return Array.isArray(o.ids) && o.ids.every((id) => typeof id === "string");
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const epic = await prisma.epic.findUnique({ where: { id: params.id }, select: { projectId: true } });
  if (!epic) {
    return withCors(request, Response.json({ error: "Epic not found" }, { status: 404 }));
  }
  const gate = await requireProjectEditAccess(request, epic.projectId);
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!isBody(body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  try {
    await reorderStories({
      epicId: params.id!,
      projectId: epic.projectId,
      storyIds: body.ids,
      actorId: gate.auth.user.sub,
      request,
    });
  } catch (err) {
    if (err instanceof ReorderMismatchError) {
      return withCors(request, Response.json({ error: err.message }, { status: 400 }));
    }
    throw err;
  }
  return withCors(request, Response.json({ ok: true }));
}
