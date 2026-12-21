import { prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";
import { fullName } from "~/lib/display";
import { outreachTitle } from "~/alumni/lib/outreach-model";
import type { Prisma, Priority } from "~/generated/prisma/client";
import { isTaskStatus, type TaskStatus } from "./task-board";
import { boardPolicy, rejectedStatusMessage } from "./board-policy";
import { createIssueForTask, normalizeRepo } from "./github-task-sync";
import { isAllowedRepo } from "~/lib/github-repo-policy.server";
import { applyTaskAssignees } from "./task-assignees.server";
import { OffTeamError } from "./project-team.server";
import { notifyTaskAssigned } from "./task-notifications.server";
import { isLinkableOffering } from "./education-board.server";
import { nextColumnPosition } from "./task-position.server";
import {
  loadBoardSprintContext,
  resolveSprintStart,
  resolveTaskDeadline,
} from "./task-sprint.server";

export class TaskCreateError extends Error {
  constructor(
    message: string,
    public status: 400 | 403 | 404,
  ) {
    super(message);
    this.name = "TaskCreateError";
  }
}

export type CreateTaskArgs = {
  projectId: string;
  actorId: string;
  title: string;
  description?: string | null;
  status?: string;
  priority?: Priority;
  startsAt?: Date | null;
  dueAt?: Date | null;
  epicId?: string | null;
  storyId?: string | null;
  domainId?: string | null;
  assigneeUserIds?: string[];
  mirrorToGithubRepo?: string | null;
  sourceRecordingId?: string | null;
  sprintStartsOn?: Date | null;
  offeringId?: string | null;
  alumId?: string | null;
  offTeam?: "reject" | "skip";
  request?: Request;
};

export async function insertTask(
  db: EventTx,
  args: {
    data: Prisma.TaskUncheckedCreateInput;
    actor: ActorInput;
    request?: Request;
    assigneeUserIds?: string[];
    offTeam?: "reject" | "skip";
  },
): Promise<{ id: string; assigneeIds: string[] }> {
  const created = await db.task.create({ data: args.data, select: { id: true } });
  await emit(db, {
    type: "task.created",
    entityId: created.id,
    actor: args.actor,
    data: { projectId: args.data.projectId, status: args.data.status ?? "Backlog" },
    request: args.request,
  });
  const { added } = await applyTaskAssignees(db, {
    taskId: created.id,
    projectId: args.data.projectId,
    actor: args.actor,
    request: args.request,
    set: args.assigneeUserIds ?? [],
    prior: [],
    offTeam: args.offTeam,
  });
  return { id: created.id, assigneeIds: added };
}

export async function createTask(a: CreateTaskArgs, tx?: EventTx): Promise<{
  id: string;
  status: TaskStatus;
  position: number;
  dueAt: Date | null;
  dueAtDefault: boolean;
  sprintStartsOn: Date | null;
}> {
  let title = a.title.trim();

  const project = await prisma.project.findUnique({
    where: { id: a.projectId },
    select: { id: true, repoUrls: true, kind: true },
  });
  if (!project) throw new TaskCreateError("Project not found", 404);
  const policy = boardPolicy(project.kind);
  if (!policy.requiresAlum && !title) throw new TaskCreateError("Title is required", 400);
  if (!policy.requiresAlum && a.alumId) throw new TaskCreateError("Alumni can only be added on the outreach board", 400);

  const status = a.status ?? policy.createStatus ?? (a.dueAt ? "Todo" : "Backlog");
  if (!isTaskStatus(status)) throw new TaskCreateError("Invalid status", 400);
  const rejected = rejectedStatusMessage(project.kind, status);
  if (rejected) throw new TaskCreateError(rejected, 400);

  let epicId = a.epicId || null;
  const storyId = a.storyId || null;
  if (storyId) {
    const story = await prisma.userStory.findUnique({
      where: { id: storyId },
      select: { epicId: true, archivedAt: true, epic: { select: { projectId: true, archivedAt: true } } },
    });
    if (!story || story.epic.projectId !== a.projectId) {
      throw new TaskCreateError("Story is not part of this project", 400);
    }
    if (story.archivedAt || story.epic.archivedAt) throw new TaskCreateError("Story is archived", 400);
    epicId = story.epicId;
  } else if (epicId) {
    const epic = await prisma.epic.findUnique({ where: { id: epicId }, select: { projectId: true, archivedAt: true } });
    if (!epic || epic.projectId !== a.projectId) {
      throw new TaskCreateError("Epic is not part of this project", 400);
    }
    if (epic.archivedAt) throw new TaskCreateError("Epic is archived", 400);
  }

  if (policy.requiresAlum) {
    if (!a.alumId) throw new TaskCreateError("Choose an alum", 400);
    if (!storyId) throw new TaskCreateError("Choose a role", 400);
    const [alum, role] = await Promise.all([
      prisma.user.findUnique({
        where: { id: a.alumId },
        select: { firstName: true, lastName: true, membershipStatus: true },
      }),
      prisma.userStory.findUnique({ where: { id: storyId }, select: { title: true } }),
    ]);
    if (!alum || alum.membershipStatus !== "Alumni") throw new TaskCreateError("Alum not found", 400);
    title = outreachTitle(fullName(alum), role?.title ?? "");
  }

  if (a.offeringId) {
    const offering = await prisma.educationOffering.findUnique({
      where: { id: a.offeringId },
      select: { id: true },
    });
    if (!offering) throw new TaskCreateError("Offering not found", 400);
    if (project.kind === "EducationBoard" && !(await isLinkableOffering(a.offeringId))) {
      throw new TaskCreateError("Choose a current or upcoming offering", 400);
    }
  }

  const sprintCtx = await loadBoardSprintContext(a.projectId);
  const sprintStart = sprintCtx
    ? resolveSprintStart(sprintCtx, {
        status,
        explicitSprintStart: a.sprintStartsOn,
        dueAt: a.dueAt,
        startsAt: a.startsAt,
      })
    : null;
  const deadline = sprintCtx
    ? await resolveTaskDeadline(sprintCtx, {
        status,
        dueAt: a.dueAt ?? null,
        sprintStart,
        offeringId: a.offeringId,
        fill: policy.deadlineRequired && !a.dueAt && status !== "Backlog",
      })
    : { dueAt: a.dueAt ?? null, dueAtDefault: false };
  const sprintStartsOn = sprintStart === null ? null : new Date(sprintStart);

  let githubRepo: string | null = null;
  if (a.mirrorToGithubRepo) {
    const requested = normalizeRepo(a.mirrorToGithubRepo);
    if (!requested) throw new TaskCreateError("Invalid GitHub repo", 400);
    const allowed = project.repoUrls.map(normalizeRepo).filter((r): r is string => !!r);
    if (!allowed.includes(requested) || !isAllowedRepo(requested)) {
      throw new TaskCreateError("That GitHub repo is not one of the project's repos", 400);
    }
    githubRepo = requested;
  }

  const position = await nextColumnPosition(a.projectId, status);
  const description = a.description?.trim() || null;

  const task = await withEventsTx(tx, (db) =>
    insertTask(db, {
      actor: memberActor(a.actorId),
      request: a.request,
      assigneeUserIds: a.assigneeUserIds,
      offTeam: a.offTeam,
      data: {
        projectId: a.projectId,
        title,
        description,
        status,
        position,
        epicId,
        storyId,
        dueAt: deadline.dueAt,
        dueAtDefault: deadline.dueAtDefault,
        sprintStartsOn,
        startsAt: a.startsAt ?? null,
        createdById: a.actorId,
        ...(a.priority ? { priority: a.priority } : {}),
        ...(a.domainId ? { domainId: a.domainId } : {}),
        ...(a.offeringId ? { offeringId: a.offeringId } : {}),
        ...(a.sourceRecordingId ? { sourceRecordingId: a.sourceRecordingId } : {}),
        ...(a.alumId ? { alumId: a.alumId } : {}),
      },
    }),
  ).catch((err: unknown) => {
      if (err instanceof OffTeamError) throw new TaskCreateError(err.message, 400);
      if ((err as { code?: string } | null)?.code === "P2002" && a.alumId) {
        throw new TaskCreateError("That alum already has an open card for this role", 400);
      }
      throw err;
    });

  afterCommit(() => {
    if (githubRepo) {
      void createIssueForTask(task.id, githubRepo).catch((err) =>
        console.error(`task ${task.id}: github mirror failed`, err),
      );
    }
    if (task.assigneeIds.length > 0) {
      void notifyTaskAssigned({
        taskId: task.id,
        addedUserIds: task.assigneeIds,
        actorUserId: a.actorId,
      }).catch((err) => console.error(`task ${task.id}: assignment notify failed`, err));
    }
  });

  return {
    id: task.id,
    status,
    position,
    dueAt: deadline.dueAt,
    dueAtDefault: deadline.dueAtDefault,
    sprintStartsOn,
  };
}
