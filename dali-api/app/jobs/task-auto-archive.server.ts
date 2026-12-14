import { prisma } from "~/lib/db.server";
import { jobByName, resolveJobSettings } from "~/jobs/registry";
import type { JobContext, JobResult } from "~/jobs/registry";
import { SYSTEM } from "~/lib/events/emit.server";
import { ARCHIVABLE_STATUSES, ARCHIVE_TASKS_MAX, archiveTasks } from "~/projects/lib/task-archive.server";

const DEFAULT_ARCHIVE_AFTER_DAYS = 7;

const SCAN_PAGE = 500;
const SCAN_MAX_PAGES = 20;

export type ArchiveSweep = { archived: number; capped: boolean };

export async function archiveIdleTasks(opts: {
  now: Date;
  archiveAfterDays: number;
  projectId?: string;
}): Promise<ArchiveSweep> {
  const cutoff = new Date(opts.now.getTime() - opts.archiveAfterDays * 24 * 60 * 60 * 1000);
  const scope = {
    ...(opts.projectId ? { projectId: opts.projectId } : {}),
    project: { kind: { not: "AlumniOutreach" as const } },
  };

  const count = await archiveTasks({
    where: { status: "Done", completedAt: { lt: cutoff }, ...scope },
    now: opts.now,
    actor: SYSTEM,
  });

  const doneCapped = count >= ARCHIVE_TASKS_MAX;
  let archived = count;
  let cursor: string | undefined;
  for (let page = 0; page < SCAN_MAX_PAGES; page++) {
    const candidates = await prisma.task.findMany({
      where: {
        archivedAt: null,
        OR: [{ status: "Cancelled" }, { status: "Done", completedAt: null }],
        ...scope,
      },
      select: { id: true, updatedAt: true },
      orderBy: { id: "asc" },
      take: SCAN_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (candidates.length === 0) return { archived, capped: doneCapped };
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
      archived += await archiveTasks({ where: { id: { in: ids } }, now: opts.now, actor: SYSTEM });
    }
    if (candidates.length < SCAN_PAGE) return { archived, capped: doneCapped };
  }
  return { archived, capped: true };
}

export const OUTREACH_ARCHIVE_GRACE_DAYS = 14;

export function initiativeEndsAt(epic: {
  endsAt: Date | null;
  communityEvent: { endsAt: Date } | null;
  scheduledMeeting: { selectedAt: Date | null } | null;
} | null): Date | null {
  return epic?.endsAt ?? epic?.communityEvent?.endsAt ?? epic?.scheduledMeeting?.selectedAt ?? null;
}

export async function archiveOutreachAfterInitiativeEnd(now: Date): Promise<ArchiveSweep> {
  const cutoff = now.getTime() - OUTREACH_ARCHIVE_GRACE_DAYS * 24 * 60 * 60 * 1000;
  let archived = 0;
  let cursor: string | undefined;
  for (let page = 0; page < SCAN_MAX_PAGES; page++) {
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
      take: SCAN_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (candidates.length === 0) return { archived, capped: false };
    cursor = candidates[candidates.length - 1]!.id;
    const ids = candidates
      .filter((c) => {
        const end = initiativeEndsAt(c.epic);
        return end !== null && end.getTime() < cutoff;
      })
      .map((c) => c.id);
    if (ids.length > 0) archived += await archiveTasks({ where: { id: { in: ids } }, now, actor: SYSTEM });
    if (candidates.length < SCAN_PAGE) return { archived, capped: false };
  }
  return { archived, capped: true };
}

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
  const idle = await archiveIdleTasks({ now, archiveAfterDays: days });
  const outreach = await archiveOutreachAfterInitiativeEnd(now);
  const count = idle.archived + outreach.archived;

  const parts: string[] = [];
  if (count > 0) parts.push(`Archived ${count} Done/Cancelled task(s) idle >${days}d`);
  if (idle.capped || outreach.capped) parts.push("hit the per-run limit, the rest goes next run");
  return { items: count, note: parts.length > 0 ? parts.join("; ") : undefined };
}
