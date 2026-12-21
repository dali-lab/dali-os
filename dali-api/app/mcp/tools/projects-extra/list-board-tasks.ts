import { prisma } from "~/lib/db.server";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { getEducationBoardProject } from "~/projects/lib/education-board.server";
import { TASK_STATUSES, type TaskStatus } from "~/projects/lib/task-board";
import { McpForbiddenError, McpInvalidError } from "../../errors";
import { offsetPage, offsetWindow, pageProps, type PageArgs } from "../../pagination";
import { currentGridSprint, isoDay, loadBoardGrid } from "../_board-sprints";
import { ATTENTION_FILTER_PROPERTY, attentionSettingsFor, attentionWhere, requireAttentionSettings, taskReasons } from "../_attention";
import { BLOCKED_BY_SELECT, DEPENDENCIES_FILTER_PROPERTY, dependenciesWhere, isTaskBlocked } from "../_dependencies";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 100 };
const OPEN_STATUSES: TaskStatus[] = ["Backlog", "Todo", "InProgress", "InReview"];
const BOARD_KINDS = { core: "CoreBoard", education: "EducationBoard" } as const;

export const LIST_BOARD_TASKS_TOOL = {
  name: "list_board_tasks",
  description:
    "List the tasks on the Core or Education taskboard. Core: Core members only. Education: current-term instructors and Core. Defaults to open work (Backlog, Todo, InProgress, InReview); pass status to include Done or Cancelled. Filter by ownerUserId (assignee), offeringId (the Education offering a task is linked to) and dueBefore (YYYY-MM-DD, inclusive). Soonest deadline first. Each task carries blocked (true while it waits on a task that is not Done or Cancelled); filter with dependencies (blocked or blocking). Filter with attention true for tasks that have gone quiet, been moved sprint after sprint, or sit in the current sprint with nobody on them; with the Progress attention flag on each task also carries attention, a list of reasons. Excludes archived tasks. Pass page.nextCursor as cursor to read the next page until page.hasMore is false. Read-only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      board: { type: "string", enum: ["core", "education"], description: "Which taskboard to read." },
      status: {
        type: "array",
        items: { type: "string", enum: TASK_STATUSES as unknown as string[] },
        maxItems: TASK_STATUSES.length,
        description: "Restrict to these statuses. Default is the open ones.",
      },
      ownerUserId: { type: "string", minLength: 1, description: "Only tasks assigned to this user." },
      offeringId: { type: "string", minLength: 1, description: "Only tasks linked to this Education offering." },
      dueBefore: { type: "string", description: "Only tasks due on or before this day (YYYY-MM-DD)." },
      dependencies: DEPENDENCIES_FILTER_PROPERTY,
      attention: ATTENTION_FILTER_PROPERTY,
      ...pageProps(PAGE_LIMITS),
    },
    required: ["board"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & {
  board: "core" | "education";
  status?: TaskStatus[];
  ownerUserId?: string;
  offeringId?: string;
  dueBefore?: string;
  dependencies?: string;
  attention?: boolean;
};

export async function runListBoardTasks(callerId: string, input: Input) {
  const kind = BOARD_KINDS[input.board];
  if (!kind) throw new McpInvalidError("board must be core or education");
  if (!(await canReadBoardKind(callerId, kind))) throw new McpForbiddenError("Forbidden");

  let dueBefore: Date | null = null;
  if (input.dueBefore) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueBefore) || Number.isNaN(Date.parse(input.dueBefore))) {
      throw new McpInvalidError("dueBefore must be YYYY-MM-DD");
    }
    dueBefore = new Date(`${input.dueBefore}T23:59:59.999Z`);
  }

  const board = await (input.board === "core" ? getCoreBoardProject() : getEducationBoardProject());
  const window = offsetWindow(input, PAGE_LIMITS);
  const now = new Date();
  const settings = input.attention ? await requireAttentionSettings(callerId) : await attentionSettingsFor(callerId);
  const grid = settings ? await loadBoardGrid(board.id, now) : null;
  const currentStart = grid ? (currentGridSprint(grid, now)?.startsOn ?? null) : null;
  const fetched = await prisma.task.findMany({
    where: {
      projectId: board.id,
      archivedAt: null,
      status: { in: input.status && input.status.length > 0 ? input.status : OPEN_STATUSES },
      ...(input.ownerUserId ? { assignees: { some: { userId: input.ownerUserId } } } : {}),
      ...(input.offeringId ? { offeringId: input.offeringId } : {}),
      ...(dueBefore ? { dueAt: { lte: dueBefore } } : {}),
      ...dependenciesWhere(input.dependencies),
      ...(input.attention && settings ? attentionWhere(settings, now, currentStart) : {}),
    },
    orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }],
    skip: window.skip,
    take: window.take,
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      dueAt: true,
      dueAtDefault: true,
      completedAt: true,
      offeringId: true,
      createdAt: true,
      assignees: { select: { userId: true } },
      activityAt: true,
      attentionAckAt: true,
      carryCount: true,
      sprintStartsOn: true,
      ...BLOCKED_BY_SELECT,
    },
  });
  const { rows, page } = offsetPage(fetched, window);
  return {
    board: input.board,
    projectId: board.id,
    page,
    tasks: rows.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueAt: t.dueAt ? isoDay(t.dueAt) : null,
      dueAtDefault: t.dueAtDefault,
      completedAt: t.completedAt?.toISOString() ?? null,
      offeringId: t.offeringId,
      createdAt: t.createdAt.toISOString(),
      assigneeUserIds: t.assignees.map((a) => a.userId),
      blocked: isTaskBlocked(t),
      ...(settings ? { attention: taskReasons(t, settings, now, currentStart) } : {}),
    })),
  };
}
