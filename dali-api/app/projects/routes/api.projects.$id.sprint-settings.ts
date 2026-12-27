import type { Route } from "./+types/api.projects.$id.sprint-settings";
import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { SprintSettingsError, updateSprintSettings } from "../lib/sprint-settings.server";

// GET  /api/projects/:id/sprint-settings — { anchor, weekday, meetingId }.
// POST /api/projects/:id/sprint-settings — body { anchor, weekday?, meetingId? };
//      re-snaps the board's open tasks to the new sprint dates.

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireProjectEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;
  const project = await prisma.project.findUnique({
    where: { id: params.id },
    select: { sprintAnchor: true, sprintWeekday: true, sprintMeetingId: true },
  });
  if (!project) return withCors(request, Response.json({ error: "Project not found" }, { status: 404 }));
  return withCors(
    request,
    Response.json({
      anchor: project.sprintAnchor,
      weekday: project.sprintWeekday,
      meetingId: project.sprintMeetingId,
    }),
  );
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireProjectEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }
  try {
    const result = await updateSprintSettings(params.id!, body as { anchor: unknown }, {
      actorId: gate.auth.user.sub,
      request,
    });
    return withCors(request, Response.json(result));
  } catch (err) {
    if (err instanceof SprintSettingsError) {
      return withCors(request, Response.json({ error: err.message }, { status: err.status }));
    }
    throw err;
  }
}
