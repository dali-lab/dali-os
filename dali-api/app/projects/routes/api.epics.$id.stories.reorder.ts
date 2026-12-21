import type { Route } from "./+types/api.epics.$id.stories.reorder";
import { requireEpicEditAccess } from "../lib/epic-access.server";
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
  const gate = await requireEpicEditAccess(request, params.id);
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
      epicId: gate.epicId,
      projectId: gate.projectId,
      storyIds: body.ids,
      actorId: gate.userId,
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
