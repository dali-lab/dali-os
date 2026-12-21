import { prisma } from "~/lib/db.server";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { emit, emitMany, SYSTEM, withEvents } from "~/lib/events/emit.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { ATTENTION_FLAG } from "~/projects/lib/attention";
import type { JobFailures } from "~/lib/job-failures.server";

export const CLEANUP_WINDOW_DAYS = 30;
export const CLOSE_BATCH = 200;
export const PROJECT_PAGE = 100;

const standardBoards = { kind: "Standard" as const, status: "Active" as const };

export type TermEndCleanup = { epicsArchived: number; tasksClosed: number; truncated: boolean };

const NOTHING: TermEndCleanup = { epicsArchived: 0, tasksClosed: 0, truncated: false };

async function closeUntouchedBacklog(term: { startDate: Date }, now: Date, deadline: number) {
  let closed = 0;
  let truncated = false;
  for (;;) {
    if (Date.now() > deadline) {
      truncated = true;
      break;
    }
    const where = {
      status: "Backlog" as const,
      archivedAt: null,
      activityAt: { lt: term.startDate },
      project: { is: standardBoards },
    };
    const rows = await prisma.task.findMany({
      where,
      select: { id: true, projectId: true },
      orderBy: { id: "asc" },
      take: CLOSE_BATCH,
    });
    if (rows.length === 0) break;
    const count = await withEvents(async (tx) => {
      const res = await tx.task.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, status: "Backlog", activityAt: { lt: term.startDate } },
        data: { status: "Cancelled", autoClosedAt: now },
      });
      await emitMany(
        tx,
        rows.map((r) => ({
          type: "task.status.changed" as const,
          entityId: r.id,
          actor: SYSTEM,
          data: { from: "Backlog", to: "Cancelled", projectId: r.projectId },
        })),
      );
      return res.count;
    });
    closed += count;
    if (rows.length < CLOSE_BATCH) break;
  }
  return { closed, truncated };
}

async function archiveDoneEpics(term: { endDate: Date }, now: Date, deadline: number, failures: JobFailures) {
  let archived = 0;
  let truncated = false;
  let cursor: string | undefined;
  for (;;) {
    const projects = await prisma.project.findMany({
      where: { ...standardBoards, epics: { some: { archivedAt: null, endsAt: { lte: term.endDate } } } },
      select: { id: true },
      orderBy: { id: "asc" },
      take: PROJECT_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (projects.length === 0) break;
    cursor = projects[projects.length - 1]!.id;
    for (const project of projects) {
      if (Date.now() > deadline) {
        truncated = true;
        break;
      }
      try {
        const rollups = await loadProjectRollups(project.id);
        const open = await prisma.epic.findMany({
          where: { projectId: project.id, archivedAt: null, endsAt: { lte: term.endDate } },
          select: { id: true },
        });
        const done = open.filter((e) => rollups.epics.get(e.id)?.effective === "Done").map((e) => e.id);
        if (done.length === 0) continue;
        archived += await withEvents(async (tx) => {
          const res = await tx.epic.updateMany({
            where: { id: { in: done }, archivedAt: null },
            data: { archivedAt: now, archivedById: null },
          });
          for (const id of done) {
            await emit(tx, {
              type: "epic.updated",
              entityId: id,
              actor: SYSTEM,
              data: { projectId: project.id, fields: ["archivedAt"] },
            });
          }
          return res.count;
        });
      } catch (err) {
        failures.record(`project ${project.id} epic archive`, err);
      }
    }
    if (truncated || projects.length < PROJECT_PAGE) break;
  }
  return { archived, truncated };
}

export async function runTermEndCleanup(now: Date, deadline: number, failures: JobFailures): Promise<TermEndCleanup> {
  if (!(await isFeatureEnabledForEveryone(ATTENTION_FLAG))) return NOTHING;
  const term = await prisma.term.findFirst({
    where: { endDate: { lt: now } },
    orderBy: { endDate: "desc" },
    select: { startDate: true, endDate: true },
  });
  if (!term || now.getTime() - term.endDate.getTime() > CLEANUP_WINDOW_DAYS * DAY_MS) return NOTHING;

  const epics = await archiveDoneEpics(term, now, deadline, failures);
  const tasks = await closeUntouchedBacklog(term, now, deadline);
  return { epicsArchived: epics.archived, tasksClosed: tasks.closed, truncated: epics.truncated || tasks.truncated };
}
