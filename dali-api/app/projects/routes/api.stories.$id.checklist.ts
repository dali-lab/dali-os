import type { Route } from "./+types/api.stories.$id.checklist";
import { prisma } from "~/lib/db.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseChecklistInput } from "../lib/task-checklist";
import { requireStoryEditAccess } from "../lib/story-access.server";
import { updateStory } from "../lib/stories.server";

// GET /api/stories/:id/checklist — { checklist: { text, done }[] }.
// PUT /api/stories/:id/checklist — body { checklist } replaces it; null or empty clears.
// Same access as story editing.

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireStoryEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;
  const story = await prisma.userStory.findUnique({ where: { id: gate.storyId }, select: { checklist: true } });
  return withCors(request, Response.json({ checklist: story?.checklist ?? [] }));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "PUT") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireStoryEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  const body = (await request.json().catch(() => null)) as { checklist?: unknown } | null;
  if (!body || typeof body !== "object" || !("checklist" in body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }
  const items = body.checklist === null ? [] : parseChecklistInput(body.checklist);
  if (items === null) {
    return withCors(request, Response.json({ error: "Invalid checklist" }, { status: 400 }));
  }
  await updateStory({
    storyId: gate.storyId,
    projectId: gate.projectId,
    fields: {},
    checklist: items,
    actorId: gate.userId,
    request,
  });
  return withCors(request, Response.json({ checklist: items }));
}
