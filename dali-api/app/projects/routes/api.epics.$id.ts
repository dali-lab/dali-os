import type { Route } from "./+types/api.epics.$id";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { deleteEpic, updateEpic, InvalidDependencyTargetError, type EpicFields } from "../lib/epics.server";
import { isTaskStatus } from "../lib/task-board";
import { canReadBoardProject } from "../lib/board-access.server";

// POST   /api/epics/:id  — edit. Body: { title?, startsAt?,
//                          endsAt?, dependsOn? }
// DELETE /api/epics/:id  — delete. Tasks pointing at this epic have
//                          their epicId nulled (both are nullable links) so
//                          nothing is orphaned or cascade-deleted. User
//                          stories are deleted with the epic (RESTRICT FK,
//                          they have no life outside it).
//
// Same permission model as project edit (isCore === Admin || Core).

type EditBody = {
  title?: string;
  description?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  dependsOn?: string[];
  statusOverride?: string | null;
};

function isEditBody(x: unknown): x is EditBody {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  if (o.title !== undefined && typeof o.title !== "string") return false;
  if (o.description !== undefined && o.description !== null && typeof o.description !== "string")
    return false;
  if (o.statusOverride !== undefined && o.statusOverride !== null && typeof o.statusOverride !== "string")
    return false;
  if (o.startsAt !== undefined && o.startsAt !== null && typeof o.startsAt !== "string")
    return false;
  if (o.endsAt !== undefined && o.endsAt !== null && typeof o.endsAt !== "string")
    return false;
  if (
    o.dependsOn !== undefined &&
    (!Array.isArray(o.dependsOn) || o.dependsOn.some((v) => typeof v !== "string"))
  )
    return false;
  return true;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const epic = await prisma.epic.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      title: true,
      description: true,
      statusOverride: true,
      projectId: true,
      dependencies: { select: { dependsOnEpicId: true } },
      blocking: { select: { epicId: true } },
    },
  });
  if (!epic || !(await canReadBoardProject(gate.auth.user.sub, epic.projectId, request))) {
    return withCors(request, Response.json({ error: "Epic not found" }, { status: 404 }));
  }
  return withCors(
    request,
    Response.json({
      id: epic.id,
      title: epic.title,
      description: epic.description,
      statusOverride: epic.statusOverride,
      dependsOn: epic.dependencies.map((d) => d.dependsOnEpicId),
      blocks: epic.blocking.map((d) => d.epicId),
    }),
  );
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST" && request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const epicId = params.id!;
  const epic = await prisma.epic.findUnique({
    where: { id: epicId },
    select: { id: true, title: true, startsAt: true, endsAt: true, projectId: true },
  });
  if (!epic) {
    return withCors(request, Response.json({ error: "Epic not found" }, { status: 404 }));
  }
  const gate = await requireProjectEditAccess(request, epic.projectId);
  if (!gate.ok) return gate.response;

  if (request.method === "DELETE") {
    await deleteEpic({
      epicId,
      projectId: epic.projectId,
      title: epic.title,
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

  const data: EpicFields = {};

  if (body.title !== undefined) {
    const title = body.title.trim();
    if (!title) {
      return withCors(request, Response.json({ error: "Title is required" }, { status: 400 }));
    }
    data.title = title;
  }
  if (body.description !== undefined) {
    // Empty string clears the description back to null.
    const desc = body.description?.trim() ?? "";
    data.description = desc === "" ? null : desc;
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
  if (body.startsAt !== undefined) {
    if (body.startsAt === null) {
      data.startsAt = null;
    } else {
      const d = new Date(body.startsAt);
      if (!Number.isFinite(d.getTime())) {
        return withCors(request, Response.json({ error: "Invalid start date" }, { status: 400 }));
      }
      data.startsAt = d;
    }
  }
  if (body.endsAt !== undefined) {
    if (body.endsAt === null) {
      data.endsAt = null;
    } else {
      const d = new Date(body.endsAt);
      if (!Number.isFinite(d.getTime())) {
        return withCors(request, Response.json({ error: "Invalid end date" }, { status: 400 }));
      }
      data.endsAt = d;
    }
  }

  // Validate the resulting range: use the incoming value where provided,
  // otherwise the stored value. Only enforce when both ends resolve to a
  // date (either side may legitimately be null).
  const effStart = data.startsAt !== undefined ? data.startsAt : epic.startsAt;
  const effEnd = data.endsAt !== undefined ? data.endsAt : epic.endsAt;
  if (effStart && effEnd && effEnd <= effStart) {
    return withCors(
      request,
      Response.json({ error: "End date must be after start date" }, { status: 400 }),
    );
  }

  try {
    await updateEpic({
      epicId,
      projectId: epic.projectId,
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
