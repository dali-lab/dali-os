import type { Route } from "./+types/api.stories.$id";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { isTaskStatus } from "../lib/task-board";
import { InvalidDependencyTargetError } from "../lib/epics.server";
import {
  deleteStory,
  isStoryPriority,
  normStoryText,
  parseStoryDay,
  updateStory,
  type StoryFields,
} from "../lib/stories.server";
import { canReadBoardProject } from "../lib/board-access.server";

// POST   /api/stories/:id  — edit. Body: { title?, notes?, startsAt?,
//                            endsAt?, dependsOn? }
// DELETE /api/stories/:id  — delete the story.
//
// Same permission model as epic edit (isCore === Admin || Core).

type EditBody = {
  title?: string;
  notes?: string | null;
  // Date-only strings (YYYY-MM-DD) or null to clear. Stored as UTC midnight so
  // the timeline's UTC day math lands on the column the user picked.
  startsAt?: string | null;
  endsAt?: string | null;
  // Full replacement set of story ids this story depends on (waits for).
  dependsOn?: string[];
  successMetric?: string | null;
  acceptanceCriteria?: string | null;
  category?: string | null;
  priority?: string | null;
  statusOverride?: string | null;
};

function isNullableString(v: unknown): boolean {
  return v === undefined || v === null || typeof v === "string";
}

function isEditBody(x: unknown): x is EditBody {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  if (o.title !== undefined && typeof o.title !== "string") return false;
  if (o.notes !== undefined && o.notes !== null && typeof o.notes !== "string") return false;
  if (!isNullableString(o.successMetric)) return false;
  if (!isNullableString(o.acceptanceCriteria)) return false;
  if (!isNullableString(o.category)) return false;
  if (!isNullableString(o.priority)) return false;
  if (!isNullableString(o.statusOverride)) return false;
  if (!isNullableString(o.startsAt)) return false;
  if (!isNullableString(o.endsAt)) return false;
  if (
    o.dependsOn !== undefined &&
    (!Array.isArray(o.dependsOn) || o.dependsOn.some((v) => typeof v !== "string"))
  ) {
    return false;
  }
  return true;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const story = await prisma.userStory.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      title: true,
      notes: true,
      priority: true,
      checklist: true,
      statusOverride: true,
      epicId: true,
      epic: { select: { title: true, projectId: true } },
      dependencies: { select: { dependsOnStoryId: true } },
      blocking: { select: { storyId: true } },
    },
  });
  if (!story || !(await canReadBoardProject(gate.auth.user.sub, story.epic.projectId, request))) {
    return withCors(request, Response.json({ error: "Story not found" }, { status: 404 }));
  }
  return withCors(
    request,
    Response.json({
      id: story.id,
      title: story.title,
      notes: story.notes,
      priority: story.priority,
      checklist: story.checklist ?? [],
      statusOverride: story.statusOverride,
      epicId: story.epicId,
      dependsOn: story.dependencies.map((d) => d.dependsOnStoryId),
      blocks: story.blocking.map((d) => d.storyId),
      epicTitle: story.epic.title,
    }),
  );
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST" && request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const storyId = params.id!;
  const story = await prisma.userStory.findUnique({
    where: { id: storyId },
    select: { id: true, epic: { select: { projectId: true } } },
  });
  if (!story) {
    return withCors(request, Response.json({ error: "Story not found" }, { status: 404 }));
  }
  const gate = await requireProjectEditAccess(request, story.epic.projectId);
  if (!gate.ok) return gate.response;

  if (request.method === "DELETE") {
    await deleteStory({
      storyId,
      projectId: story.epic.projectId,
      actorId: gate.auth.user.sub,
      request,
    });
    return withCors(request, Response.json({ ok: true }));
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!isEditBody(body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  const data: StoryFields = {};

  if (body.title !== undefined) {
    const title = body.title.trim();
    if (!title) {
      return withCors(request, Response.json({ error: "Title is required" }, { status: 400 }));
    }
    data.title = title;
  }
  if (body.notes !== undefined) {
    const notes = body.notes?.trim() ?? "";
    data.notes = notes === "" ? null : notes;
  }
  if (body.successMetric !== undefined) data.successMetric = normStoryText(body.successMetric);
  if (body.acceptanceCriteria !== undefined)
    data.acceptanceCriteria = normStoryText(body.acceptanceCriteria);
  if (body.category !== undefined) data.category = normStoryText(body.category);
  if (body.priority !== undefined) {
    if (body.priority === null || body.priority === "") {
      data.priority = null;
    } else if (isStoryPriority(body.priority)) {
      data.priority = body.priority;
    } else {
      return withCors(request, Response.json({ error: "Invalid priority" }, { status: 400 }));
    }
  }

  if (body.statusOverride !== undefined) {
    if (body.statusOverride === null || body.statusOverride === "") {
      data.statusOverride = null;
    } else if (isTaskStatus(body.statusOverride)) {
      data.statusOverride = body.statusOverride;
    } else {
      return withCors(request, Response.json({ error: "Invalid statusOverride" }, { status: 400 }));
    }
  }

  for (const key of ["startsAt", "endsAt"] as const) {
    const raw = body[key];
    if (raw === undefined) continue;
    if (raw === null || raw === "") {
      data[key] = null;
      continue;
    }
    const parsed = parseStoryDay(raw);
    if (!parsed) {
      return withCors(request, Response.json({ error: `Invalid ${key}` }, { status: 400 }));
    }
    data[key] = parsed;
  }

  try {
    await updateStory({
      storyId,
      projectId: story.epic.projectId,
      fields: data,
      dependsOn: body.dependsOn,
      actorId: gate.auth.user.sub,
      request,
    });
  } catch (err) {
    if (err instanceof InvalidDependencyTargetError) {
      return withCors(request, Response.json({ error: "Invalid dependency target" }, { status: 400 }));
    }
    throw err;
  }
  return withCors(request, Response.json({ ok: true }));
}
