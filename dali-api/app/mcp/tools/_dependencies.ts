import type { Prisma } from "~/generated/prisma/client";
import { McpInvalidError } from "../errors";
import { isOpenStatus } from "~/projects/lib/blocked";

export const DEPENDENCIES_FILTER_PROPERTY = {
  type: "string",
  enum: ["blocked", "blocking"],
  description:
    "blocked: only tasks that wait on something not yet Done or Cancelled. blocking: only open tasks that an open task waits on.",
} as const;

export const CLOSED_STATUSES = ["Done", "Cancelled"] as const;

export const BLOCKED_BY_SELECT = {
  dependencies: { select: { dependsOnTask: { select: { status: true, archivedAt: true } } } },
} as const;

type BlockerRows = { dependencies: { dependsOnTask: { status: string; archivedAt: Date | null } }[] };

export function isTaskBlocked(task: BlockerRows): boolean {
  return task.dependencies.some((d) => d.dependsOnTask.archivedAt === null && isOpenStatus(d.dependsOnTask.status));
}

export function dependenciesWhere(filter: string | undefined): Prisma.TaskWhereInput {
  if (filter === undefined) return {};
  const open = { notIn: [...CLOSED_STATUSES] };
  if (filter === "blocked") {
    return { dependencies: { some: { dependsOnTask: { archivedAt: null, status: open } } } };
  }
  if (filter === "blocking") {
    return { status: open, blocking: { some: { task: { archivedAt: null, status: open } } } };
  }
  throw new McpInvalidError("dependencies must be blocked or blocking");
}
