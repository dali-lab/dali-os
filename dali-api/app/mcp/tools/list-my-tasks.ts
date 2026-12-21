// MCP `list_my_tasks` — every project Task the authenticated member is
// assigned to, with epic/project context. By default hides Done and
// Cancelled. Filter by status or project. Requires the `mcp:read` scope.

import { prisma } from "~/lib/db.server";
import { TASK_STATUSES, type TaskStatus } from "~/projects/lib/task-board";
import { isoDay } from "./_board-sprints";
import { BLOCKED_BY_SELECT, DEPENDENCIES_FILTER_PROPERTY, dependenciesWhere, isTaskBlocked } from "./_dependencies";
import { ATTENTION_FILTER_PROPERTY, attentionWhere, requireAttentionSettings, attentionSettingsFor, taskReasons } from "./_attention";
import { offsetPage, offsetWindow, pageProps, type PageArgs } from "../pagination";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 100 };

export const LIST_MY_TASKS_TOOL = {
  name: "list_my_tasks",
  description:
    "List project tasks the authenticated DALI OS member is assigned to. Defaults to open work (excludes Done and Cancelled). Each task carries its sprint fields (sprintStartsOn, carryCount, completedAt, dueAtDefault, offeringId). Excludes archived tasks and archived projects. Each task names its epic; epicArchived is true when that epic is archived. Each task carries blocked (true while it waits on a task that is not Done or Cancelled). Filter by status, projectId, dependencies (blocked or blocking) or attention (true: only tasks that have gone quiet or been moved sprint after sprint). With the Progress attention flag on each task also carries attention, a list of reasons it needs a look. Pass page.nextCursor as cursor to read the next page until page.hasMore is false.",
  inputSchema: {
    type: "object" as const,
    properties: {
      status: {
        type: "array",
        items: {
          type: "string",
          enum: TASK_STATUSES as unknown as string[],
        },
        maxItems: TASK_STATUSES.length,
        description:
          "Restrict to these task statuses. Default ['Todo','InProgress','InReview'] — pass explicit list to include Done/Cancelled.",
      },
      projectId: {
        type: "string",
        minLength: 1,
        description: "Restrict to a single project.",
      },
      dependencies: DEPENDENCIES_FILTER_PROPERTY,
      attention: ATTENTION_FILTER_PROPERTY,
      ...pageProps(PAGE_LIMITS),
    },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & {
  status?: TaskStatus[];
  projectId?: string;
  dependencies?: string;
  attention?: boolean;
};

const DEFAULT_OPEN_STATUSES: TaskStatus[] = ["Todo", "InProgress", "InReview"];

export async function runListMyTasks(callerId: string, input: Input) {
  const window = offsetWindow(input, PAGE_LIMITS);
  const statuses =
    input.status && input.status.length > 0 ? input.status : DEFAULT_OPEN_STATUSES;

  const now = new Date();
  const settings = input.attention ? await requireAttentionSettings(callerId) : await attentionSettingsFor(callerId);
  const fetched = await prisma.task.findMany({
    where: {
      ...(input.attention && settings ? attentionWhere(settings, now, null) : {}),
      assignees: { some: { userId: callerId } },
      archivedAt: null,
      project: { status: { not: "Archived" } },
      status: { in: statuses },
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...dependenciesWhere(input.dependencies),
    },
    orderBy: [{ dueAt: "asc" }, { priority: "desc" }, { createdAt: "desc" }, { id: "asc" }],
    skip: window.skip,
    take: window.take,
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      dueAt: true,
      sprintStartsOn: true,
      carryCount: true,
      completedAt: true,
      dueAtDefault: true,
      offeringId: true,
      createdAt: true,
      projectId: true,
      project: { select: { name: true } },
      epicId: true,
      epic: { select: { title: true, archivedAt: true } },
      domain: { select: { displayName: true } },
      assignees: { select: { userId: true } },
      activityAt: true,
      attentionAckAt: true,
      ...BLOCKED_BY_SELECT,
    },
  });

  const { rows, page } = offsetPage(fetched, window);

  return {
    page,
    tasks: rows.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueAt: t.dueAt?.toISOString() ?? null,
      sprintStartsOn: isoDay(t.sprintStartsOn),
      carryCount: t.carryCount ?? 0,
      completedAt: t.completedAt?.toISOString() ?? null,
      dueAtDefault: t.dueAtDefault ?? false,
      offeringId: t.offeringId ?? null,
      createdAt: t.createdAt.toISOString(),
      projectId: t.projectId,
      projectName: t.project.name,
      epicId: t.epicId,
      epicTitle: t.epic?.title ?? null,
      epicArchived: t.epic?.archivedAt != null,
      domainName: t.domain?.displayName ?? null,
      assigneeUserIds: t.assignees.map((a) => a.userId),
      blocked: isTaskBlocked(t),
      ...(settings ? { attention: taskReasons(t, settings, now, null) } : {}),
    })),
  };
}
