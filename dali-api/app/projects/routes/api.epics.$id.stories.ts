import type { Route } from "./+types/api.epics.$id.stories";
import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import {
  createStory,
  isStoryPriority,
  normStoryText,
  parseStoryDay,
  type StoryPriority,
} from "../lib/stories.server";

// POST /api/epics/:id/stories
//
// Create a user story under an epic. Body: { title, notes?, startsAt?,
// endsAt?, successMetric?, acceptanceCriteria?, category?, priority? }.
// position is appended after the current max.
// Dependencies aren't set here — a brand-new story has nothing to point at yet;
// they're added via POST /api/stories/:id.
// Same permission model as epic edit (isCore === Admin || Core).

type Body = {
  title: string;
  notes?: string | null;
  // Date-only strings (YYYY-MM-DD) or null. Stored as UTC midnight so the
  // timeline's UTC day math lands on the column the user picked.
  startsAt?: string | null;
  endsAt?: string | null;
  successMetric?: string | null;
  acceptanceCriteria?: string | null;
  category?: string | null;
  priority?: string | null;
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
  if (!isNullableString(o.priority)) return false;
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
  const epicId = params.id!;
  const epic = await prisma.epic.findUnique({
    where: { id: epicId },
    select: { id: true, projectId: true },
  });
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

  const title = body.title.trim();
  if (!title) {
    return withCors(request, Response.json({ error: "Title is required" }, { status: 400 }));
  }

  if (body.priority != null && body.priority !== "" && !isStoryPriority(body.priority)) {
    return withCors(request, Response.json({ error: "Invalid priority" }, { status: 400 }));
  }
  for (const key of ["startsAt", "endsAt"] as const) {
    if (body[key] != null && body[key] !== "" && !parseDay(body[key])) {
      return withCors(request, Response.json({ error: `Invalid ${key}` }, { status: 400 }));
    }
  }

  const story = await createStory({
    epicId,
    projectId: epic.projectId,
    fields: {
      title,
      notes: normStoryText(body.notes),
      startsAt: parseDay(body.startsAt),
      endsAt: parseDay(body.endsAt),
      successMetric: normStoryText(body.successMetric),
      acceptanceCriteria: normStoryText(body.acceptanceCriteria),
      priority:
        body.priority != null && body.priority !== "" ? (body.priority as StoryPriority) : null,
      category: normStoryText(body.category),
    },
    actorId: gate.auth.user.sub,
    request,
  });

  return withCors(request, Response.json({ id: story.id }));
}
