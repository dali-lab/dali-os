import type { Route } from "./+types/api.epics.$id";
import { prisma, type Prisma } from "~/lib/db.server";
import { requireMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { logAuditEvent } from "~/lib/audit";
import { isTaskStatus, type TaskStatus } from "../lib/task-board";
import { canReadBoardProject } from "../lib/board-access.server";

// POST   /api/epics/:id  — edit. Body: { title?, status?, startsAt?,
//                          endsAt?, dependsOn? }
// DELETE /api/epics/:id  — delete. Tasks pointing at this epic have
//                          their epicId nulled (both are nullable links) so
//                          nothing is orphaned or cascade-deleted. User
//                          stories are deleted with the epic (RESTRICT FK,
//                          they have no life outside it).
//
// Same permission model as project edit (isCore === Admin || Core).

const EPIC_STATUSES = ["Backlog", "Open", "InProgress", "Done", "Cancelled"] as const;
type EpicStatus = (typeof EPIC_STATUSES)[number];
function isEpicStatus(x: unknown): x is EpicStatus {
  return typeof x === "string" && (EPIC_STATUSES as readonly string[]).includes(x);
}

type EditBody = {
  title?: string;
  description?: string | null;
  status?: string;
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
  if (o.status !== undefined && typeof o.status !== "string") return false;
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
  const gate = await requireMemberSession(request);
  if (!gate.ok) return gate.response;
  const epic = await prisma.epic.findUnique({
    where: { id: params.id },
    select: { id: true, title: true, description: true, statusOverride: true, projectId: true },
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
    const [unlinkedTasks, deletedStories] = await prisma.$transaction([
      prisma.task.updateMany({ where: { epicId }, data: { epicId: null } }),
      prisma.userStory.deleteMany({ where: { epicId } }),
      prisma.epic.delete({ where: { id: epicId } }),
    ]);
    await logAuditEvent({
      action: "epic.delete",
      userId: gate.auth.user.sub,
      targetId: epicId,
      metadata: {
        title: epic.title,
        projectId: epic.projectId,
        tasksUnlinked: unlinkedTasks.count,
        storiesDeleted: deletedStories.count,
      },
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

  const data: {
    title?: string;
    description?: string | null;
    status?: EpicStatus;
    startsAt?: Date | null;
    endsAt?: Date | null;
    statusOverride?: TaskStatus | null;
  } = {};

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
  if (body.status !== undefined) {
    if (!isEpicStatus(body.status)) {
      return withCors(request, Response.json({ error: "Invalid status" }, { status: 400 }));
    }
    data.status = body.status;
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

  const ops: Prisma.PrismaPromise<unknown>[] = [
    prisma.epic.update({ where: { id: epicId }, data }),
  ];

  // Dependencies are replaced wholesale, mirroring the story route: each id
  // must be another epic in the same project. (Cycles aren't blocked — the
  // arrows are advisory, and the unique index dedupes repeats.)
  if (body.dependsOn !== undefined) {
    const ids = [...new Set(body.dependsOn)].filter((x) => x && x !== epicId);
    if (ids.length > 0) {
      const valid = await prisma.epic.count({
        where: { id: { in: ids }, projectId: epic.projectId },
      });
      if (valid !== ids.length) {
        return withCors(
          request,
          Response.json({ error: "Invalid dependency target" }, { status: 400 }),
        );
      }
    }
    ops.push(
      prisma.epicDependency.deleteMany({ where: { epicId } }),
      ...ids.map((depId) =>
        prisma.epicDependency.create({
          data: { epicId, dependsOnEpicId: depId },
        }),
      ),
    );
  }

  await prisma.$transaction(ops);
  return withCors(request, Response.json({ ok: true }));
}
