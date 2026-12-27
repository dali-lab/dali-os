
import { prisma } from "~/lib/db.server";
import { canEditProject } from "./access";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { getEducationBoardProject } from "~/projects/lib/education-board.server";
import { TASK_STATUSES } from "~/projects/lib/task-board";
import { createTask, TaskCreateError } from "~/projects/lib/task-create.server";
import { updateTask } from "~/projects/lib/task-update.server";
import { isoDay, loadBoardGrid, resolveSprintInput, sprintByStart } from "./_board-sprints";

const PRIORITIES = ["Low", "Normal", "High", "Urgent"] as const;
type Priority = (typeof PRIORITIES)[number];

export const CREATE_TASK_PROPERTIES = {
  projectId: {
    type: "string",
    minLength: 1,
    description: "Required unless `board` is set.",
  },
  board: {
    type: "string",
    enum: ["core", "education"],
    description:
      "File the task on the Core taskboard (Core members only) or the Education taskboard (current-term instructors and Core) instead of a project. projectId is ignored.",
  },
  title: { type: "string", minLength: 1, maxLength: 500 },
  description: {
    type: "string",
    description: "Optional plain-text / Markdown description.",
  },
  status: {
    type: "string",
    enum: TASK_STATUSES as unknown as string[],
    description:
      "Defaults to 'Todo' when dueAt or a sprint is set, otherwise 'Backlog'. A task outside Backlog with no dueAt gets its sprint's default deadline.",
  },
  priority: { type: "string", enum: PRIORITIES as unknown as string[] },
  epicId: { type: "string", description: "Optional epic linkage." },
  storyId: {
    type: "string",
    description:
      "Optional parent user story. Pins the task's epic to the story's epic (overrides epicId).",
  },
  domainId: { type: "string", description: "Optional domain chip." },
  startsAt: {
    type: "string",
    description:
      "Timeline start (ISO timestamp, planning only). Empty string or omitted = no start.",
  },
  dueAt: {
    type: "string",
    description: "ISO timestamp. Empty string or omitted = no deadline.",
  },
  sprintStartsOn: {
    type: "string",
    description:
      "Plan the task in the board's sprint that starts on this date (YYYY-MM-DD, as returned by list_sprints). Empty string = Backlog, no sprint. Omitted: outside Backlog the task lands in the sprint containing its dueAt, else the current sprint.",
  },
  sprintNumber: {
    type: "integer",
    minimum: 0,
    description: "Alternative to sprintStartsOn: the sprint number within the board's current term.",
  },
  offeringId: {
    type: "string",
    description: "Optional EducationOffering this task belongs to.",
  },
  assigneeUserIds: {
    type: "array",
    items: { type: "string" },
    description: "User ids to assign. Omit or empty for unassigned.",
  },
  dependsOn: {
    type: "array",
    items: { type: "string" },
    description: "Ids of tasks in the same project this task waits on. It counts as blocked while any of them is not Done or Cancelled.",
  },
  mirrorToGithubRepo: {
    type: "string",
    description:
      "If set, mirror this task to a GitHub issue in the given repo (must appear in the project's repoUrls). Empty string disables.",
  },
};

type Input = {
  projectId?: string;
  board?: "core" | "education";
  title: string;
  description?: string;
  status?: string;
  priority?: Priority;
  epicId?: string;
  storyId?: string;
  domainId?: string;
  startsAt?: string;
  dueAt?: string;
  sprintStartsOn?: string;
  sprintNumber?: number;
  offeringId?: string;
  assigneeUserIds?: string[];
  dependsOn?: string[];
  mirrorToGithubRepo?: string;
  /** Meeting notes model (specs/meeting-notes-model.md §4): set only by the
   *  "Create tasks" action item flow, never by the MCP tool's own input
   *  schema — backlinks Task.sourceRecordingId to the meeting it came from. */
  sourceRecordingId?: string;
};

export class CreateTaskError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "CreateTaskError";
  }
}

export async function runCreateTask(callerId: string, rawInput: Input) {
  let projectId = rawInput.projectId ?? "";
  if (rawInput.board) {
    const kind = rawInput.board === "core" ? "CoreBoard" : "EducationBoard";
    if (!(await canReadBoardKind(callerId, kind))) throw new CreateTaskError("Forbidden", 403);
    projectId = (await (rawInput.board === "core" ? getCoreBoardProject() : getEducationBoardProject())).id;
  } else if (!projectId) {
    throw new CreateTaskError("projectId or board is required", 400);
  } else if (!(await canEditProject(callerId, projectId))) {
    throw new CreateTaskError("Forbidden", 403);
  }

  const startsAt = parseDate(rawInput.startsAt, "startsAt");
  const dueAt = parseDate(rawInput.dueAt, "dueAt");

  const sprintGiven = rawInput.sprintStartsOn !== undefined || rawInput.sprintNumber != null;
  const status =
    rawInput.status ?? (dueAt || (sprintGiven && rawInput.sprintStartsOn !== "") ? "Todo" : "Backlog");
  const inputGrid = sprintGiven ? await loadBoardGrid(projectId) : null;
  const explicit = inputGrid
    ? resolveSprintInput(inputGrid, { sprintStartsOn: rawInput.sprintStartsOn, sprintNumber: rawInput.sprintNumber })
    : undefined;

  const dependsOn = [...new Set(rawInput.dependsOn ?? [])].filter(Boolean);
  if (dependsOn.length > 0) {
    const valid = await prisma.task.count({ where: { id: { in: dependsOn }, projectId } });
    if (valid !== dependsOn.length) throw new CreateTaskError("Invalid dependency target", 400);
  }

  try {
    const created = await createTask({
      projectId,
      actorId: callerId,
      title: rawInput.title,
      description: rawInput.description,
      status,
      priority: rawInput.priority,
      startsAt,
      dueAt,
      epicId: rawInput.epicId,
      storyId: rawInput.storyId,
      domainId: rawInput.domainId,
      assigneeUserIds: rawInput.assigneeUserIds,
      mirrorToGithubRepo: rawInput.mirrorToGithubRepo,
      sourceRecordingId: rawInput.sourceRecordingId,
      sprintStartsOn: explicit ? new Date(explicit.startsOn) : null,
      offeringId: rawInput.offeringId || null,
    });
    if (dependsOn.length > 0) {
      await updateTask({ taskId: created.id, actorId: callerId, patch: { dependsOnTaskIds: dependsOn } });
    }
    const grid = created.sprintStartsOn ? await loadBoardGrid(projectId) : null;
    const sprint = grid ? sprintByStart(grid, created.sprintStartsOn) : null;
    return {
      ...created,
      sprintStartsOn: sprint ? isoDay(sprint.startsOn) : null,
      sprintNumber: sprint?.number ?? null,
      dueAt: created.dueAt?.toISOString() ?? null,
    };
  } catch (err) {
    if (err instanceof TaskCreateError) throw new CreateTaskError(err.message, err.status);
    throw err;
  }
}

function parseDate(raw: string | undefined, field: string): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) throw new CreateTaskError(`Invalid ${field}`, 400);
  return d;
}
