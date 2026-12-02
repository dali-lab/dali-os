import type { TaskStatus } from "~/generated/prisma/client";

export type Rollup = {
  computed: TaskStatus;
  override: TaskStatus | null;
  effective: TaskStatus;
};

export function rollupStatus(children: readonly TaskStatus[]): TaskStatus {
  if (children.length === 0) return "Backlog";
  const live = children.filter((s) => s !== "Cancelled");
  if (live.length === 0) return "Cancelled";
  if (live.every((s) => s === "Done")) return "Done";
  if (live.every((s) => s === "Done" || s === "InReview")) return "InReview";
  const done = live.some((s) => s === "Done");
  if (done || live.some((s) => s === "InProgress" || s === "InReview")) return "InProgress";
  if (live.every((s) => s === "Backlog")) return "Backlog";
  return "Todo";
}

export function withOverride(computed: TaskStatus, override: TaskStatus | null | undefined): Rollup {
  const set = override ?? null;
  return { computed, override: set, effective: set ?? computed };
}

export function storyRollup(
  taskStatuses: readonly TaskStatus[],
  override: TaskStatus | null | undefined,
): Rollup {
  return withOverride(rollupStatus(taskStatuses), override);
}

export function epicRollup(
  input: { storyEffective: readonly TaskStatus[]; looseTaskStatuses: readonly TaskStatus[] },
  override: TaskStatus | null | undefined,
): Rollup {
  return withOverride(rollupStatus([...input.storyEffective, ...input.looseTaskStatuses]), override);
}
