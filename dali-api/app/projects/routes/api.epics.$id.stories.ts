import type { Route } from "./+types/api.epics.$id.stories";
import { requireEpicEditAccess } from "../lib/epic-access.server";
import { withCors, handlePreflight } from "~/lib/cors";
import {
  createStory,
  EpicArchivedError,
  normStoryText,
  parseStoryDay,
  STORY_NOTES_TEMPLATE,
} from "../lib/stories.server";
import { ownerIfOnTeam } from "../lib/project-team.server";

type Body = {
  title: string;
  notes?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  successMetric?: string | null;
  acceptanceCriteria?: string | null;
  category?: string | null;
};

function isNullableString(v: unknown): boolean {
  return v === undefined || v === null || typeof v === "string";
}

function isBody(x: unknown): x is Body {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  if (typeof o.title !== "string") return false;
  if (o.notes != null && typeof o.notes !== "string") return false;
  if (!isNullableString(o.startsAt)) return false;
  if (!isNullableString(o.endsAt)) return false;
  if (!isNullableString(o.successMetric)) return false;
  if (!isNullableString(o.acceptanceCriteria)) return false;
  if (!isNullableString(o.category)) return false;
  return true;
}

function parseDay(v: string | null | undefined): Date | null {
  if (v == null || v === "") return null;
  return parseStoryDay(v);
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

  const title = body.title.trim();
  if (!title) {
    return withCors(request, Response.json({ error: "Title is required" }, { status: 400 }));
  }

  for (const key of ["startsAt", "endsAt"] as const) {
    if (body[key] != null && body[key] !== "" && !parseDay(body[key])) {
      return withCors(request, Response.json({ error: `Invalid ${key}` }, { status: 400 }));
    }
  }

  let story: { id: string };
  try {
    story = await createStory({
      epicId: gate.epicId,
      projectId: gate.projectId,
      fields: {
        title,
        notes: normStoryText(body.notes) ?? STORY_NOTES_TEMPLATE,
        ownerId: await ownerIfOnTeam(gate.projectId, gate.userId, { request }),
        startsAt: parseDay(body.startsAt),
        endsAt: parseDay(body.endsAt),
        successMetric: normStoryText(body.successMetric),
        acceptanceCriteria: normStoryText(body.acceptanceCriteria),
        category: normStoryText(body.category),
      },
      actorId: gate.userId,
      request,
    });
  } catch (err) {
    if (err instanceof EpicArchivedError) {
      return withCors(request, Response.json({ error: err.message }, { status: 400 }));
    }
    throw err;
  }

  return withCors(request, Response.json({ id: story.id }));
}
