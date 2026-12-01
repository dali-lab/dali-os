import { TASK_STATUSES, isTaskStatus, type TaskStatus } from "~/projects/lib/task-board";
import type { Rollup } from "~/projects/lib/rollup-status";
import { McpInvalidError } from "../errors";

export const STATUS_OVERRIDE_PROPERTY = {
  type: ["string", "null"],
  enum: [...TASK_STATUSES, null],
  description:
    "Pin the displayed status to a task status (Backlog, Todo, InProgress, InReview, Done, Cancelled). Null clears the pin so the status follows the tasks again.",
} as const;

export function parseStatusOverride(value: unknown): TaskStatus | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "" || value === "auto") return null;
  if (!isTaskStatus(value)) throw new McpInvalidError("Invalid statusOverride");
  return value;
}

export function rollupFields(rollup: Rollup) {
  return {
    status: rollup.effective,
    computedStatus: rollup.computed,
    statusOverride: rollup.override,
  };
}
