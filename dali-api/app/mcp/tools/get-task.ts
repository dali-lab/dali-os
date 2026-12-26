// MCP `get_task` — full drill-down on a single task: description, checklist,
// comment thread, assignees, GitHub mirror, linked project files. The list
// tools/resources intentionally return summary rows; this is the detail read.
// Read access is any authenticated member, except tasks on a hidden board
// (the Core board), which only Core members can read.

import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { isOpenStatus } from "~/projects/lib/blocked";
import { attentionSettings } from "~/projects/lib/attention-settings.server";
import { taskReasons } from "./_attention";
import { currentGridSprint } from "./_board-sprints";
import { requireBoardRead } from "./access";
import { isoDay, loadBoardGrid, sprintByStart } from "./_board-sprints";
import { keysetPage, keysetWindow, pageProps, type PageArgs } from "../pagination";

const COMMENT_PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };

export const GET_TASK_TOOL = {
  name: "get_task",
  description:
    "Get a task's full detail: description, checklist, its epic and story (each with an archived flag), comments, assignees, GitHub link, linked files, and its sprint fields (sprintStartsOn, sprintNumber, carryCount, completedAt, dueAtDefault, offeringId). With the Progress attention flag on it also carries attention, the reasons it needs a look (quiet-in-progress, quiet-in-review, carried, unassigned-in-sprint). blockedBy lists the tasks it waits on and blocks the tasks waiting on it, each as { id, title, status }; blocked is true while any blockedBy task is not Done or Cancelled. Core board tasks are readable by Core members only. Read-only. Comments are the newest page, shown oldest first, with commentCount as the total. When commentsPage.hasMore is true, pass commentsPage.nextCursor as cursor (with the same limit) to read the next older comments.",
  inputSchema: {
    type: "object" as const,
    properties: {
      taskId: {
        type: "string",
        minLength: 1,
        description: "Task.id, as returned by `list_my_tasks` or the board/backlog resources.",
      },
      ...pageProps(COMMENT_PAGE_LIMITS),
    },
    required: ["taskId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & { taskId: string };

export class GetTaskError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "GetTaskError";
  }
}

export async function runGetTask(callerId: string, input: Input) {
  const window = keysetWindow(input, COMMENT_PAGE_LIMITS, [
    { field: "createdAt", direction: "desc", type: "date" },
  ]);
  const task = await prisma.task.findUnique({
    where: { id: input.taskId },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      priority: true,
      dueAt: true,
      startsAt: true,
      storyId: true,
      sprintStartsOn: true,
      carryCount: true,
      completedAt: true,
      dueAtDefault: true,
      offeringId: true,
      archivedAt: true,
      activityAt: true,
      attentionAckAt: true,
      checklist: true,
      githubRepo: true,
      githubIssueNumber: true,
      githubIssueUrl: true,
      createdAt: true,
      updatedAt: true,
      project: { select: { id: true, name: true, kind: true } },
      epic: { select: { id: true, title: true, archivedAt: true } },
      story: { select: { id: true, title: true, archivedAt: true, epic: { select: { archivedAt: true } } } },
      domain: { select: { name: true } },
      createdBy: { select: { id: true, firstName: true, lastName: true } },
      assignees: {
        select: { user: { select: { id: true, firstName: true, lastName: true } } },
      },
      _count: { select: { comments: true } },
      comments: {
        where: window.where,
        orderBy: window.orderBy,
        take: window.take,
        select: {
          id: true,
          body: true,
          createdAt: true,
          author: { select: { id: true, firstName: true, lastName: true } },
        },
      },
      files: { select: { file: { select: { id: true, title: true } } } },
      dependencies: {
        select: { dependsOnTask: { select: { id: true, title: true, status: true, archivedAt: true } } },
      },
      blocking: { select: { task: { select: { id: true, title: true, status: true, archivedAt: true } } } },
    },
  });
  if (!task) throw new GetTaskError(`Task ${input.taskId} not found`, 404);
  await requireBoardRead(callerId, task.project.kind);
  if (task.project.kind === "AlumniOutreach") {
    throw new GetTaskError("Alumni outreach cards are not read with the task tools", 400);
  }
  const settings = await attentionSettings();
  const grid = await loadBoardGrid(task.project.id);
  const sprint = grid ? sprintByStart(grid, task.sprintStartsOn) : null;
  const { rows: newestComments, page: commentsPage } = keysetPage(
    task.comments,
    window,
    task._count.comments,
  );

  const now = new Date();
  const attention = task.archivedAt ? undefined : taskReasons(
    {
      status: task.status,
      activityAt: task.activityAt,
      attentionAckAt: task.attentionAckAt,
      carryCount: task.carryCount,
      sprintStartsOn: task.sprintStartsOn,
      assignees: task.assignees.map((a) => ({ userId: a.user.id })),
    },
    settings,
    now,
    grid ? (currentGridSprint(grid, now)?.startsOn ?? null) : null,
  );
  const blockedBy = task.dependencies.map((d) => d.dependsOnTask).filter((t) => t.archivedAt === null);
  const blocks = task.blocking.map((d) => d.task).filter((t) => t.archivedAt === null);
  const brief = ({ id, title, status }: { id: string; title: string; status: string }) => ({ id, title, status });

  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueAt: task.dueAt?.toISOString() ?? null,
    startsAt: task.startsAt?.toISOString() ?? null,
    storyId: task.storyId ?? null,
    sprintStartsOn: isoDay(task.sprintStartsOn),
    sprintNumber: sprint?.number ?? null,
    carryCount: task.carryCount ?? 0,
    completedAt: task.completedAt?.toISOString() ?? null,
    dueAtDefault: task.dueAtDefault ?? false,
    offeringId: task.offeringId ?? null,
    archivedAt: task.archivedAt?.toISOString() ?? null,
    checklist: task.checklist ?? [],
    project: { id: task.project.id, name: task.project.name },
    epic: task.epic ? { id: task.epic.id, title: task.epic.title, archived: task.epic.archivedAt != null } : null,
    story: task.story
      ? {
          id: task.story.id,
          title: task.story.title,
          archived: task.story.archivedAt != null || task.story.epic.archivedAt != null,
        }
      : null,
    domainName: task.domain?.name ?? null,
    assignees: task.assignees.map((a) => ({ id: a.user.id, name: fullName(a.user) })),
    commentCount: task._count.comments,
    commentsPage,
    comments: [...newestComments].reverse().map((c) => ({
      id: c.id,
      author: { id: c.author.id, name: fullName(c.author) },
      body: c.body,
      createdAt: c.createdAt.toISOString(),
    })),
    github:
      task.githubRepo && task.githubIssueNumber
        ? { repo: task.githubRepo, issueNumber: task.githubIssueNumber, url: task.githubIssueUrl }
        : null,
    linkedFiles: task.files.map((f) => f.file),
    blockedBy: blockedBy.map(brief),
    blocks: blocks.map(brief),
    blocked: blockedBy.some((t) => isOpenStatus(t.status)),
    ...(attention ? { attention } : {}),
    createdBy: { id: task.createdBy.id, name: fullName(task.createdBy) },
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}
