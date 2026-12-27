import type { Prisma } from "~/generated/prisma/client";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import {
  taskAttention,
  type AttentionSettings,
  type TaskReason,
} from "~/projects/lib/attention";

export const ATTENTION_FILTER_PROPERTY = {
  type: "boolean",
  description:
    "true: only tasks that need attention (quiet In progress or In review, moved sprint after sprint, or in the current sprint with nobody on them).",
};

export const ATTENTION_TASK_SELECT = {
  status: true,
  activityAt: true,
  attentionAckAt: true,
  carryCount: true,
  sprintStartsOn: true,
  assignees: { select: { userId: true } },
} as const;

type AttentionRow = {
  status: string;
  activityAt: Date;
  attentionAckAt: Date | null;
  carryCount: number | null;
  sprintStartsOn: Date | null;
  assignees: { userId: string }[];
};

export function taskReasons(
  task: AttentionRow,
  settings: AttentionSettings,
  now: Date,
  currentSprintStart: number | null,
): TaskReason[] {
  return taskAttention(
    {
      status: task.status,
      activityAt: task.activityAt,
      attentionAckAt: task.attentionAckAt,
      carryCount: task.carryCount ?? 0,
      sprintStartsOn: task.sprintStartsOn ? task.sprintStartsOn.getTime() : null,
      assigneeCount: task.assignees.length,
    },
    settings,
    now.getTime(),
    currentSprintStart,
  );
}

export function attentionWhere(
  settings: AttentionSettings,
  now: Date,
  currentSprintStart: number | null,
): Prisma.TaskWhereInput {
  const quiet = (status: "InProgress" | "InReview", days: number): Prisma.TaskWhereInput => {
    const cutoff = new Date(now.getTime() - days * DAY_MS);
    return {
      status,
      activityAt: { lte: cutoff },
      OR: [{ attentionAckAt: null }, { attentionAckAt: { lte: cutoff } }],
    };
  };
  const clauses: Prisma.TaskWhereInput[] = [
    quiet("InProgress", settings.inProgressQuietDays),
    quiet("InReview", settings.inReviewQuietDays),
    { status: { in: ["Todo", "InProgress", "InReview"] }, carryCount: { gte: settings.carrySprints } },
  ];
  if (currentSprintStart !== null) {
    clauses.push({
      status: { in: ["Todo", "InProgress", "InReview"] },
      sprintStartsOn: new Date(currentSprintStart),
      assignees: { none: {} },
    });
  }
  return { OR: clauses };
}
