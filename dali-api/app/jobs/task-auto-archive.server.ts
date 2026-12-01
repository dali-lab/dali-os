// Auto-archive job: sweeps tasks that have sat in a terminal status
// (Done / Cancelled) past the configured threshold and stamps
// Task.archivedAt so they drop off the project board (the loader filters
// archivedAt: null). Rows are preserved, not deleted.
//
// Idempotent by construction: the `archivedAt: null` guard means a re-run
// (e.g. after a crashed lease) never re-archives an already-archived task,
// and a single bounded updateMany keeps per-tick work well under the lease.
//
// The project board's Archive button uses `archiveTerminalTasks` (no idle
// threshold) so managers clear Done/Cancelled off the board immediately;
// the weekly job keeps the age-gated sweep via `archiveIdleTasks`.

import { prisma } from "~/lib/db.server";
import { jobByName, resolveJobSettings } from "~/jobs/registry";
import type { JobContext, JobResult } from "~/jobs/registry";
import { ARCHIVABLE_STATUSES } from "~/projects/lib/task-archive.server";

const DEFAULT_ARCHIVE_AFTER_DAYS = 7;

const FALLBACK_PAGE = 500;
const FALLBACK_MAX_PAGES = 20;

export async function archiveIdleTasks(opts: {
  now: Date;
  archiveAfterDays: number;
  projectId?: string;
}): Promise<number> {
  const cutoff = new Date(opts.now.getTime() - opts.archiveAfterDays * 24 * 60 * 60 * 1000);
  const scope = {
    ...(opts.projectId ? { projectId: opts.projectId } : {}),
    project: { kind: { not: "AlumniOutreach" as const } },
  };

  const { count } = await prisma.task.updateMany({
    where: { archivedAt: null, status: "Done", completedAt: { lt: cutoff }, ...scope },
    data: { archivedAt: opts.now },
  });

  // Cancelled tasks and Done rows without completedAt: age from the latest
  // terminal status change, else updatedAt.
  let archived = count;
  let cursor: string | undefined;
  for (let page = 0; page < FALLBACK_MAX_PAGES; page++) {
    const candidates = await prisma.task.findMany({
      where: {
        archivedAt: null,
        OR: [{ status: "Cancelled" }, { status: "Done", completedAt: null }],
        ...scope,
      },
      select: { id: true, updatedAt: true },
      orderBy: { id: "asc" },
      take: FALLBACK_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (candidates.length === 0) break;
    cursor = candidates[candidates.length - 1]!.id;

    const changes = await prisma.taskStatusChange.groupBy({
      by: ["taskId"],
      where: { taskId: { in: candidates.map((c) => c.id) }, toStatus: { in: [...ARCHIVABLE_STATUSES] } },
      _max: { changedAt: true },
    });
    const lastChange = new Map(changes.map((c) => [c.taskId, c._max.changedAt]));
    const ids = candidates
      .filter((c) => (lastChange.get(c.id) ?? c.updatedAt).getTime() < cutoff.getTime())
      .map((c) => c.id);
    if (ids.length > 0) {
      const res = await prisma.task.updateMany({
        where: { id: { in: ids }, archivedAt: null },
        data: { archivedAt: opts.now },
      });
      archived += res.count;
    }
    if (candidates.length < FALLBACK_PAGE) break;
  }

  return archived;
}

export const OUTREACH_ARCHIVE_GRACE_DAYS = 14;
const OUTREACH_ARCHIVE_PAGE = 500;

export function initiativeEndsAt(epic: {
  endsAt: Date | null;
  communityEvent: { endsAt: Date } | null;
  scheduledMeeting: { selectedAt: Date | null } | null;
} | null): Date | null {
  return epic?.endsAt ?? epic?.communityEvent?.endsAt ?? epic?.scheduledMeeting?.selectedAt ?? null;
}

export async function archiveOutreachAfterInitiativeEnd(now: Date): Promise<number> {
  const cutoff = now.getTime() - OUTREACH_ARCHIVE_GRACE_DAYS * 24 * 60 * 60 * 1000;
  const candidates = await prisma.task.findMany({
    where: {
      archivedAt: null,
      status: { in: [...ARCHIVABLE_STATUSES] },
      project: { kind: "AlumniOutreach" },
      epicId: { not: null },
    },
    select: {
      id: true,
      epic: {
        select: {
          endsAt: true,
          communityEvent: { select: { endsAt: true } },
          scheduledMeeting: { select: { selectedAt: true } },
        },
      },
    },
    orderBy: { id: "asc" },
    take: OUTREACH_ARCHIVE_PAGE,
  });
  const ids = candidates
    .filter((c) => {
      const end = initiativeEndsAt(c.epic);
      return end !== null && end.getTime() < cutoff;
    })
    .map((c) => c.id);
  if (ids.length === 0) return 0;
  const { count } = await prisma.task.updateMany({
    where: { id: { in: ids }, archivedAt: null },
    data: { archivedAt: now },
  });
  return count;
}

/** Resolve the operator-editable threshold (Admin → Jobs), falling back to default. */
export async function resolveArchiveAfterDays(): Promise<number> {
  const def = jobByName("task-auto-archive");
  if (!def) return DEFAULT_ARCHIVE_AFTER_DAYS;
  const row = await prisma.scheduledJob.findUnique({
    where: { name: "task-auto-archive" },
    select: { settings: true },
  });
  const settings = resolveJobSettings(def, row?.settings ?? null);
  return settings.archiveAfterDays ?? DEFAULT_ARCHIVE_AFTER_DAYS;
}

export async function runTaskAutoArchive({
  now,
  settings,
}: JobContext): Promise<JobResult> {
  const days = settings.archiveAfterDays ?? DEFAULT_ARCHIVE_AFTER_DAYS;
  const count =
    (await archiveIdleTasks({ now, archiveAfterDays: days })) + (await archiveOutreachAfterInitiativeEnd(now));

  return {
    items: count,
    note:
      count > 0
        ? `Archived ${count} Done/Cancelled task(s) idle >${days}d`
        : undefined,
  };
}
