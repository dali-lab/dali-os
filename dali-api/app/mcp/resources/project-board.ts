// MCP resource `dali://projects/{projectId}/board` — full board snapshot for
// a project: every sprint on the board (per-board boundaries, current flagged),
// the tasks planned in each sprint grouped by status column, plus the backlog
// (tasks with no sprint). A task sits in the sprint stored in its
// sprintStartsOn; legacy rows without one fall back to the sprint containing
// their dates. Lets a client cache one payload instead of looping through
// list_sprints/list_my_tasks. Read-only.

import { prisma } from "~/lib/db.server";
import { TASK_STATUSES, type TaskStatus } from "~/projects/lib/task-board";
import { fullName } from "~/lib/display";
import { easternToday } from "~/lib/lab-weeks.shared";
import { requireBoardRead } from "../tools/access";
import {
  currentGridSprint,
  gridSprints,
  isoDay,
  loadBoardGrid,
  sprintByStart,
  sprintForDay,
  sprintPhase,
} from "../tools/_board-sprints";

export const PROJECT_BOARD_RESOURCE = {
  uriTemplate: "dali://projects/{projectId}/board",
  name: "Project board",
  description:
    "A project's full sprint board: every sprint on the board (startsOn, endsOn, dueDefault, current) with its tasks grouped by status (Todo, InProgress, InReview, Done, Cancelled), plus the backlog (tasks with no sprint). Each card carries sprintStartsOn, carryCount, completedAt and dueAtDefault. Boards with sprint anchor None have no sprints, so every task is in the backlog list. Core board: Core members only. Archived tasks (Done or Cancelled tasks moved off the board) are left out: read them with list_archived_tasks (needs edit access to the project). One round-trip; sized to one project.",
  mimeType: "application/json",
  requiredScope: "mcp:read" as const,
};

const URI_REGEX = /^dali:\/\/projects\/([^/]+)\/board$/;

export function matchProjectBoardUri(uri: string): { projectId: string } | null {
  const m = URI_REGEX.exec(uri);
  return m ? { projectId: m[1] } : null;
}

export class ProjectBoardNotFoundError extends Error {
  constructor(id: string) {
    super(`Project ${id} not found`);
    this.name = "ProjectBoardNotFoundError";
  }
}

export async function readProjectBoardResource(projectId: string, callerId?: string): Promise<string> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, status: true, kind: true },
  });
  if (!project) throw new ProjectBoardNotFoundError(projectId);
  if (callerId) await requireBoardRead(callerId, project.kind);

  const [tasks, grid] = await Promise.all([
    prisma.task.findMany({
      where: { projectId, archivedAt: null },
      orderBy: [{ status: "asc" }, { position: "asc" }],
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        startsAt: true,
        dueAt: true,
        dueAtDefault: true,
        sprintStartsOn: true,
        carryCount: true,
        completedAt: true,
        epicId: true,
        position: true,
        assignees: {
          select: {
            user: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
    }),
    loadBoardGrid(projectId),
  ]);

  type Card = {
    id: string;
    title: string;
    status: TaskStatus;
    priority: string;
    epicId: string | null;
    dueAt: string | null;
    dueAtDefault: boolean;
    sprintStartsOn: string | null;
    carryCount: number;
    completedAt: string | null;
    assignees: { id: string; name: string }[];
  };

  function emptyBoard(): Record<TaskStatus, Card[]> {
    return Object.fromEntries(
      TASK_STATUSES.map((s) => [s, [] as Card[]]),
    ) as Record<TaskStatus, Card[]>;
  }

  const today = easternToday(new Date());
  const current = grid ? currentGridSprint(grid) : null;
  const sprintBoards = new Map<number, Record<TaskStatus, Card[]>>();
  const backlog = emptyBoard();
  let backlogOpen = 0;

  for (const t of tasks) {
    const card: Card = {
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      epicId: t.epicId,
      dueAt: t.dueAt?.toISOString() ?? null,
      dueAtDefault: t.dueAtDefault ?? false,
      sprintStartsOn: isoDay(t.sprintStartsOn),
      carryCount: t.carryCount ?? 0,
      completedAt: t.completedAt?.toISOString() ?? null,
      assignees: t.assignees.map((a) => ({
        id: a.user.id,
        name: fullName(a.user),
      })),
    };
    let sprint = grid ? sprintByStart(grid, t.sprintStartsOn) : null;
    const anchor = t.dueAt ?? t.startsAt;
    if (!sprint && grid && !t.sprintStartsOn && anchor && t.status !== "Backlog") sprint = sprintForDay(grid, anchor);
    if (sprint) {
      if (!sprintBoards.has(sprint.startsOn)) sprintBoards.set(sprint.startsOn, emptyBoard());
      sprintBoards.get(sprint.startsOn)![t.status].push(card);
    } else {
      backlog[t.status].push(card);
      if (t.status !== "Done" && t.status !== "Cancelled") backlogOpen += 1;
    }
  }

  return JSON.stringify(
    {
      project: {
        id: project.id,
        name: project.name,
        status: project.status,
      },
      anchor: grid?.anchor ?? null,
      sprints: (grid ? gridSprints(grid) : []).map((s) => ({
        term: s.term,
        number: s.number,
        label: `Sprint ${s.number}`,
        phase: sprintPhase(s, today),
        current: !!current && current.termId === s.termId && current.number === s.number,
        startsOn: isoDay(s.startsOn),
        endsOn: isoDay(s.endsOn),
        dueDefault: isoDay(s.dueDefault),
        tasks: sprintBoards.get(s.startsOn) ?? emptyBoard(),
      })),
      backlog: {
        openCount: backlogOpen,
        tasks: backlog,
      },
    },
    null,
    2,
  );
}
