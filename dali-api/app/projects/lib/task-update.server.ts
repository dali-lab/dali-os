import { prisma, Prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { outreachTitle } from "~/alumni/lib/outreach-model";
import { afterCommit, emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { applyTaskAssignees } from "./task-assignees.server";
import { OffTeamAssigneeError } from "./project-team.server";
import { isLinkableOffering } from "./education-board.server";
import { syncIssueForTask } from "./github-task-sync";
import { notifyTaskAssigned } from "./task-notifications.server";
import type { ChecklistItem } from "./task-checklist";
import {
  currentSprintStart,
  defaultDeadlineForSprint,
  educationDefaultDeadline,
  loadBoardSprintContext,
  snapToBoardSprint,
} from "./task-sprint.server";

export class TaskUpdateError extends Error {
  constructor(
    message: string,
    public status: 400 | 404,
  ) {
    super(message);
    this.name = "TaskUpdateError";
  }
}

export type Priority = "Low" | "Normal" | "High" | "Urgent";

export type TaskPatch = Partial<{
  title: string;
  description: string | null;
  priority: Priority;
  startsAt: Date | null;
  dueAt: Date | null;
  dueAtDefault: boolean;
  epicId: string | null;
  storyId: string | null;
  domainId: string | null;
  checklist: ChecklistItem[] | null;
  assigneeUserIds: string[];
  dependsOnTaskIds: string[];
  sprintStartsOn: Date | null;
  offeringId: string | null;
  alumId: string;
}>;

const has = (patch: TaskPatch, key: keyof TaskPatch) => patch[key] !== undefined;

export async function updateTask(a: {
  taskId: string;
  actorId: string;
  patch: TaskPatch;
  request?: Request;
}, tx?: EventTx): Promise<{ noop: boolean }> {
  const { taskId, actorId, patch } = a;
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      githubIssueNumber: true,
      projectId: true,
      epicId: true,
      storyId: true,
      status: true,
      sprintStartsOn: true,
      dueAtDefault: true,
      offeringId: true,
      alumId: true,
      project: { select: { kind: true } },
    },
  });
  if (!task) throw new TaskUpdateError("Task not found", 404);

  const data: {
    title?: string;
    description?: string | null;
    priority?: Priority;
    startsAt?: Date | null;
    dueAt?: Date | null;
    domainId?: string | null;
    epicId?: string | null;
    storyId?: string | null;
    checklist?: ChecklistItem[] | typeof Prisma.JsonNull;
    dueAtDefault?: boolean;
    sprintStartsOn?: Date | null;
    offeringId?: string | null;
    alumId?: string | null;
  } = {};
  if (has(patch, "title")) data.title = patch.title;
  if (has(patch, "description")) data.description = patch.description;
  if (has(patch, "priority")) data.priority = patch.priority;
  if (has(patch, "startsAt")) data.startsAt = patch.startsAt;
  if (has(patch, "dueAt")) {
    data.dueAt = patch.dueAt;
    data.dueAtDefault = !!patch.dueAt && patch.dueAtDefault === true;
  }
  if (has(patch, "domainId")) data.domainId = patch.domainId;
  if (has(patch, "checklist")) {
    data.checklist = patch.checklist && patch.checklist.length > 0 ? patch.checklist : Prisma.JsonNull;
  }

  if (has(patch, "offeringId") && patch.offeringId) {
    const offering = await prisma.educationOffering.findUnique({
      where: { id: patch.offeringId },
      select: { id: true },
    });
    if (!offering) throw new TaskUpdateError("Offering not found", 400);
  }
  const touchesEducationFields = has(patch, "offeringId") || (has(patch, "dueAt") && patch.dueAt === null);
  const onEducationBoard =
    touchesEducationFields &&
    (await prisma.project.findUnique({ where: { id: task.projectId }, select: { kind: true } }))?.kind ===
      "EducationBoard";
  if (onEducationBoard && patch.offeringId && !(await isLinkableOffering(patch.offeringId))) {
    throw new TaskUpdateError("Choose a current or upcoming offering", 400);
  }
  if (has(patch, "offeringId")) data.offeringId = patch.offeringId;
  const eduDueRefill =
    onEducationBoard &&
    task.status !== "Backlog" &&
    ((has(patch, "dueAt") && patch.dueAt === null) || (has(patch, "offeringId") && task.dueAtDefault && !has(patch, "dueAt")));
  if (eduDueRefill) {
    data.dueAt = await educationDefaultDeadline(has(patch, "offeringId") ? (patch.offeringId ?? null) : task.offeringId);
    data.dueAtDefault = true;
  }

  const sprintExplicit = has(patch, "sprintStartsOn");
  const dueCleared = has(patch, "dueAt") && patch.dueAt === null && task.status !== "Backlog";
  const dueSetOnUnplanned =
    !!patch.dueAt && task.sprintStartsOn === null && !sprintExplicit && task.status !== "Backlog";
  if (sprintExplicit || dueCleared || dueSetOnUnplanned) {
    const ctx = await loadBoardSprintContext(task.projectId);
    if (ctx) {
      let start: number | null = task.sprintStartsOn ? task.sprintStartsOn.getTime() : null;
      if (sprintExplicit) {
        start = patch.sprintStartsOn ? snapToBoardSprint(ctx, patch.sprintStartsOn.getTime()) : null;
        data.sprintStartsOn = start === null ? null : new Date(start);
        if (task.dueAtDefault && !has(patch, "dueAt")) {
          const due = defaultDeadlineForSprint(ctx, start);
          if (due) data.dueAt = due;
        }
      } else if (dueSetOnUnplanned) {
        start = snapToBoardSprint(ctx, patch.dueAt!.getTime());
        data.sprintStartsOn = start === null ? null : new Date(start);
      }
      if (dueCleared) {
        const due = defaultDeadlineForSprint(ctx, start ?? currentSprintStart(ctx));
        if (due) {
          data.dueAt = due;
          data.dueAtDefault = true;
          if (start === null && !task.sprintStartsOn) {
            data.sprintStartsOn = new Date(currentSprintStart(ctx)!);
          }
        }
      }
    }
  }

  const epicInPatch = has(patch, "epicId");
  const storyInPatch = has(patch, "storyId");
  if (epicInPatch || storyInPatch) {
    const currentEpicId = task.epicId ?? null;
    const currentStoryId = task.storyId ?? null;
    let nextEpicId = epicInPatch ? (patch.epicId ?? null) : currentEpicId;
    let nextStoryId = storyInPatch ? (patch.storyId ?? null) : currentStoryId;

    if (nextStoryId !== null) {
      const story = await prisma.userStory.findUnique({
        where: { id: nextStoryId },
        select: { epicId: true, archivedAt: true, epic: { select: { projectId: true, archivedAt: true } } },
      });
      if (!story || story.epic.projectId !== task.projectId) {
        throw new TaskUpdateError("Story is not part of this project", 400);
      }
      if (nextStoryId !== currentStoryId && (story.archivedAt || story.epic.archivedAt)) {
        throw new TaskUpdateError("Story is archived", 400);
      }
      if (storyInPatch) {
        nextEpicId = story.epicId;
      } else if (nextEpicId !== story.epicId) {
        nextStoryId = null;
      }
    }

    if (nextStoryId === null && nextEpicId !== null && nextEpicId !== currentEpicId) {
      const epic = await prisma.epic.findUnique({
        where: { id: nextEpicId },
        select: { projectId: true, archivedAt: true },
      });
      if (!epic || epic.projectId !== task.projectId) {
        throw new TaskUpdateError("Epic is not part of this project", 400);
      }
      if (epic.archivedAt) throw new TaskUpdateError("Epic is archived", 400);
    }

    if (nextEpicId !== currentEpicId) data.epicId = nextEpicId;
    if (nextStoryId !== currentStoryId) data.storyId = nextStoryId;
  }

  const onOutreach = task.project?.kind === "AlumniOutreach";
  if (has(patch, "alumId") && !onOutreach) throw new TaskUpdateError("Alumni can only be set on the outreach board", 400);
  if (onOutreach && (has(patch, "alumId") || "storyId" in data)) {
    const nextAlumId = has(patch, "alumId") ? patch.alumId! : task.alumId;
    const nextStoryId = "storyId" in data ? data.storyId : task.storyId;
    const [alum, role] = await Promise.all([
      nextAlumId
        ? prisma.user.findUnique({
            where: { id: nextAlumId },
            select: { firstName: true, lastName: true, membershipStatus: true },
          })
        : null,
      nextStoryId ? prisma.userStory.findUnique({ where: { id: nextStoryId }, select: { title: true } }) : null,
    ]);
    if (!alum || alum.membershipStatus !== "Alumni") throw new TaskUpdateError("Alum not found", 400);
    if (!role) throw new TaskUpdateError("Choose a role", 400);
    if (has(patch, "alumId")) data.alumId = nextAlumId;
    data.title = outreachTitle(fullName(alum), role.title);
  }

  const assigneeIds = patch.assigneeUserIds;
  const dependsOn =
    patch.dependsOnTaskIds === undefined
      ? null
      : [...new Set(patch.dependsOnTaskIds)].filter((x) => x && x !== taskId);
  if (dependsOn && dependsOn.length > 0) {
    const valid = await prisma.task.count({
      where: { id: { in: dependsOn }, projectId: task.projectId },
    });
    if (valid !== dependsOn.length) throw new TaskUpdateError("Invalid dependency target", 400);
  }

  if (Object.keys(data).length === 0 && !assigneeIds && !dependsOn) return { noop: true };

  let addedAssigneeIds: string[] = [];
  await withEventsTx(tx, async (db) => {
    await db.task.update({ where: { id: taskId }, data: { ...data, activityAt: new Date() } });
    if (assigneeIds) {
      const result = await applyTaskAssignees(db, {
        taskId,
        projectId: task.projectId,
        actor: memberActor(actorId),
        request: a.request,
        set: assigneeIds,
      });
      addedAssigneeIds = result.added;
    }
    if (dependsOn) {
      await db.taskDependency.deleteMany({ where: { taskId } });
      if (dependsOn.length > 0) {
        await db.taskDependency.createMany({
          data: dependsOn.map((depId) => ({ taskId, dependsOnTaskId: depId })),
        });
      }
    }
    const fields = [...Object.keys(data), ...(dependsOn ? ["dependsOn"] : [])];
    if (fields.length > 0) {
      await emit(db, {
        type: "task.updated",
        entityId: taskId,
        actor: memberActor(actorId),
        data: { projectId: task.projectId, fields },
        request: a.request,
      });
    }
  }).catch((err: unknown) => {
    if (err instanceof OffTeamAssigneeError) throw new TaskUpdateError(err.message, 400);
    throw err;
  });

  afterCommit(() => {
    if (addedAssigneeIds.length > 0) {
      void notifyTaskAssigned({ taskId, addedUserIds: addedAssigneeIds, actorUserId: actorId }).catch(
        (err) => console.error(`task ${taskId}: assignment notify failed`, err),
      );
    }
  });

  const syncableChanged =
    "title" in data ||
    !!assigneeIds ||
    "description" in data ||
    "priority" in data ||
    "dueAt" in data ||
    "domainId" in data ||
    "epicId" in data;
  if (task.githubIssueNumber !== null && syncableChanged) {
    afterCommit(() => {
      void syncIssueForTask(taskId).catch((err) =>
        console.error(`task ${taskId}: github sync failed`, err),
      );
    });
  }

  return { noop: false };
}

export async function deleteTask(a: {
  taskId: string;
  actorId: string;
  request?: Request;
}, tx?: EventTx): Promise<{ title: string; projectId: string }> {
  const task = await prisma.task.findUnique({
    where: { id: a.taskId },
    select: { id: true, title: true, projectId: true },
  });
  if (!task) throw new TaskUpdateError("Task not found", 404);

  await withEventsTx(tx, async (db) => {
    await db.taskAssignee.deleteMany({ where: { taskId: a.taskId } });
    await db.taskComment.deleteMany({ where: { taskId: a.taskId } });
    await db.task.delete({ where: { id: a.taskId } });
    await emit(db, {
      type: "task.deleted",
      entityId: a.taskId,
      actor: memberActor(a.actorId),
      data: { projectId: task.projectId },
      auditMetadata: { title: task.title },
      request: a.request,
    });
  });
  return { title: task.title, projectId: task.projectId };
}
