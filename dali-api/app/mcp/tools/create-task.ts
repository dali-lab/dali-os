
import { canEditProject } from "./access";
import { isCore } from "~/lib/roles";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { TASK_STATUSES } from "~/projects/lib/task-board";
import { createTask, TaskCreateError } from "~/projects/lib/task-create.server";
import { prisma } from "~/lib/db.server";
import {
  currentGridSprint,
  isoDay,
  loadBoardGrid,
  resolveSprintInput,
  sprintDueAt,
  sprintForDay,
  type GridSprint,
} from "./_board-sprints";

const PRIORITIES = ["Low", "Normal", "High", "Urgent"] as const;
type Priority = (typeof PRIORITIES)[number];

export const CREATE_TASK_PROPERTIES = {
  projectId: {
    type: "string",
    minLength: 1,
    description: "Required unless `core` is true.",
  },
  core: {
    type: "boolean",
    description:
      "Set true to file the task on the Core taskboard instead of a project. Core members only; projectId is ignored.",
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
  mirrorToGithubRepo: {
    type: "string",
    description:
      "If set, mirror this task to a GitHub issue in the given repo (must appear in the project's repoUrls). Empty string disables.",
  },
};

type Input = {
  projectId?: string;
  core?: boolean;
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
  if (rawInput.core) {
    if (!(await isCore(callerId))) throw new CreateTaskError("Forbidden", 403);
    projectId = (await getCoreBoardProject()).id;
  } else if (!projectId) {
    throw new CreateTaskError("projectId or core is required", 400);
  } else if (!(await canEditProject(callerId, projectId))) {
    throw new CreateTaskError("Forbidden", 403);
  }

  const startsAt = parseDate(rawInput.startsAt, "startsAt");
  let dueAt = parseDate(rawInput.dueAt, "dueAt");

  const sprintGiven = rawInput.sprintStartsOn !== undefined || rawInput.sprintNumber != null;
  const status =
    rawInput.status ?? (dueAt || (sprintGiven && rawInput.sprintStartsOn !== "") ? "Todo" : "Backlog");
  const grid = sprintGiven || status !== "Backlog" ? await loadBoardGrid(projectId) : null;
  const explicit =
    grid && sprintGiven
      ? resolveSprintInput(grid, { sprintStartsOn: rawInput.sprintStartsOn, sprintNumber: rawInput.sprintNumber })
      : undefined;
  let sprint: GridSprint | null = null;
  if (explicit !== undefined) sprint = explicit;
  else if (grid && status !== "Backlog") {
    sprint = dueAt ? sprintForDay(grid, dueAt) : currentGridSprint(grid);
  }
  let dueAtDefault = false;
  if (!dueAt && sprint && status !== "Backlog") {
    dueAt = sprintDueAt(sprint);
    dueAtDefault = true;
  }

  if (rawInput.offeringId) {
    const offering = await prisma.educationOffering.findUnique({
      where: { id: rawInput.offeringId },
      select: { id: true },
    });
    if (!offering) throw new CreateTaskError("Offering not found", 400);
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
      sprintStartsOn: sprint ? new Date(sprint.startsOn) : null,
      dueAtDefault,
      offeringId: rawInput.offeringId || null,
    });
    return {
      ...created,
      sprintStartsOn: sprint ? isoDay(sprint.startsOn) : null,
      sprintNumber: sprint?.number ?? null,
      dueAt: dueAt?.toISOString() ?? null,
      dueAtDefault,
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
