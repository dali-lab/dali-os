// MCP resource `dali://projects/{projectId}/backlog` — every task on a project
// that is not planned in a sprint (no sprintStartsOn). The project
// board resource includes a count but not the cards themselves; backlog is
// exposed separately because it can be large and a client may only need it when
// planning the next sprint.

import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { requireBoardRead } from "../tools/access";
import { BLOCKED_BY_SELECT, dependenciesWhere, isTaskBlocked } from "../tools/_dependencies";

export const PROJECT_BACKLOG_RESOURCE = {
  uriTemplate: "dali://projects/{projectId}/backlog",
  name: "Project backlog",
  description:
    "Every task on a project that is not planned in a sprint (no sprintStartsOn), excluding Done, Cancelled and archived tasks. Returns at most 200 tasks, highest priority first, with total and truncated. Each task carries blocked (true while it waits on a task that is not Done or Cancelled); add ?dependencies=blocked or ?dependencies=blocking to the URI to keep only those tasks; when truncated, list_my_tasks with projectId reads the caller's own tasks on the project. Use this when planning the next sprint.",
  mimeType: "application/json",
  requiredScope: "mcp:read" as const,
};

const URI_REGEX = /^dali:\/\/projects\/([^/?]+)\/backlog(?:\?dependencies=(blocked|blocking))?$/;

export function matchProjectBacklogUri(uri: string): { projectId: string; dependencies?: string } | null {
  const m = URI_REGEX.exec(uri);
  return m ? { projectId: m[1], ...(m[2] ? { dependencies: m[2] } : {}) } : null;
}

export class ProjectBacklogNotFoundError extends Error {
  constructor(id: string) {
    super(`Project ${id} not found`);
    this.name = "ProjectBacklogNotFoundError";
  }
}

const BACKLOG_LIMIT = 200;

export async function readProjectBacklogResource(projectId: string, callerId?: string, dependencies?: string): Promise<string> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, kind: true },
  });
  if (!project) throw new ProjectBacklogNotFoundError(projectId);
  if (callerId) await requireBoardRead(callerId, project.kind);

  const where = {
    projectId,
    sprintStartsOn: null,
    archivedAt: null,
    status: { notIn: ["Done", "Cancelled"] as ("Done" | "Cancelled")[] },
    ...dependenciesWhere(dependencies),
  };
  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
    where,
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    take: BACKLOG_LIMIT,
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      epicId: true,
      epic: { select: { title: true, archivedAt: true } },
      dueAt: true,
      dueAtDefault: true,
      carryCount: true,
      ...BLOCKED_BY_SELECT,
      assignees: {
        select: {
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      },
    },
    }),
    prisma.task.count({ where }),
  ]);

  return JSON.stringify(
    {
      project: { id: project.id, name: project.name },
      total,
      truncated: total > tasks.length,
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        epicId: t.epicId,
        epicTitle: t.epic?.title ?? null,
        epicArchived: t.epic?.archivedAt != null,
        dueAt: t.dueAt?.toISOString() ?? null,
        dueAtDefault: t.dueAtDefault ?? false,
        carryCount: t.carryCount ?? 0,
        blocked: isTaskBlocked(t),
        assignees: t.assignees.map((a) => ({
          id: a.user.id,
          name: fullName(a.user),
        })),
      })),
    },
    null,
    2,
  );
}
