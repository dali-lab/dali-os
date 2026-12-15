import type { Prisma } from "~/generated/prisma/client";
import { emitMany, withEvents, type ActorInput } from "~/lib/events/emit.server";

export const ARCHIVABLE_STATUSES = ["Done", "Cancelled"] as const;

const ARCHIVE_BATCH = 200;
const ARCHIVE_MAX_BATCHES = 50;
export const ARCHIVE_TASKS_MAX = ARCHIVE_BATCH * ARCHIVE_MAX_BATCHES;

export async function archiveTasks(opts: {
  where: Prisma.TaskWhereInput;
  now: Date;
  actor: ActorInput;
  request?: Request;
}): Promise<number> {
  let archived = 0;
  for (let batch = 0; batch < ARCHIVE_MAX_BATCHES; batch++) {
    const count = await withEvents(async (db) => {
      const rows = await db.task.findMany({
        where: { AND: [opts.where, { archivedAt: null }] },
        select: { id: true, projectId: true },
        orderBy: { id: "asc" },
        take: ARCHIVE_BATCH,
      });
      if (rows.length === 0) return 0;
      const { count } = await db.task.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, archivedAt: null },
        data: { archivedAt: opts.now },
      });
      await emitMany(
        db,
        rows.map((r) => ({
          type: "task.archived" as const,
          entityId: r.id,
          actor: opts.actor,
          data: { projectId: r.projectId },
          request: opts.request,
        })),
      );
      return count;
    });
    archived += count;
    if (count < ARCHIVE_BATCH) break;
  }
  return archived;
}

export function archiveTerminalTasks(opts: {
  now: Date;
  projectId: string;
  actor: ActorInput;
  request?: Request;
}): Promise<number> {
  return archiveTasks({
    where: {
      projectId: opts.projectId,
      project: { kind: { not: "AlumniOutreach" } },
      status: { in: [...ARCHIVABLE_STATUSES] },
    },
    now: opts.now,
    actor: opts.actor,
    request: opts.request,
  });
}
