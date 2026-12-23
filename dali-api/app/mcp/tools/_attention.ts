import type { Prisma } from "~/generated/prisma/client";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import {
  ATTENTION_FLAG,
  taskAttention,
  type AttentionSettings,
  type TaskReason,
} from "~/projects/lib/attention";
import { attentionSettings } from "~/projects/lib/attention-settings.server";
import { McpInvalidError } from "../errors";

export const ATTENTION_FILTER_PROPERTY = {
  type: "boolean",
  description:
    "true: only tasks that need attention (quiet In progress or In review, moved sprint after sprint, or in the current sprint with nobody on them). Needs the Progress attention flag.",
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

export async function attentionSettingsFor(userId: string): Promise<AttentionSettings | null> {
  const roles = await getUserRoles(userId);
  return (await isFeatureEnabled(ATTENTION_FLAG, userId, roles)) ? attentionSettings() : null;
}

export async function requireAttentionSettings(userId: string): Promise<AttentionSettings> {
  const settings = await attentionSettingsFor(userId);
  if (!settings) throw new McpInvalidError("The attention filter is not turned on");
  return settings;
}

export function taskReasons(
  task: AttentionRow,
  settings: AttentionSettings | null,
  now: Date,
  currentSprintStart: number | null,
): TaskReason[] | undefined {
  if (!settings) return undefined;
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
