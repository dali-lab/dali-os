import type { TaskStatus } from "~/projects/lib/task-board";
import { statusLabelFor } from "~/lib/task-status-labels";

export const OUTREACH_STATUS_KEYS = ["not_asked", "asked", "replied", "confirmed", "declined"] as const;
export type OutreachStatusKey = (typeof OUTREACH_STATUS_KEYS)[number];

export const OUTREACH_STATUS_TO_TASK: Record<OutreachStatusKey, TaskStatus> = {
  not_asked: "Todo",
  asked: "InProgress",
  replied: "InReview",
  confirmed: "Done",
  declined: "Cancelled",
};

export function outreachStatusLabel(status: TaskStatus): string {
  return statusLabelFor("AlumniOutreach", status);
}
