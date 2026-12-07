import type { JobContext, JobResult } from "~/jobs/registry";
import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { DRIVE_PAGE_KINDS } from "~/drive/lib/drive.server";
import { isRoot } from "~/drive/lib/drive-roots";
import { purgePage } from "~/drive/lib/page-trash.server";
import { purgeFile } from "~/drive/lib/file-lifecycle.server";

const DAY_MS = 24 * 60 * 60 * 1000;
export const DRIVE_TRASH_PURGE_JOB = "drive-trash-purge";
export const TRASH_RETENTION_DEFAULT_DAYS = 30;
export const TRASH_RETENTION_MAX_DAYS = 365;

export async function trashRetentionDays(): Promise<number | null> {
  const job = await prisma.scheduledJob.findUnique({
    where: { name: DRIVE_TRASH_PURGE_JOB },
    select: { enabled: true, settings: true },
  });
  if (!job?.enabled) return null;
  const days = (job.settings as Record<string, unknown> | null)?.days;
  return typeof days === "number" && Number.isFinite(days) && days >= 1 && days <= TRASH_RETENTION_MAX_DAYS
    ? days
    : TRASH_RETENTION_DEFAULT_DAYS;
}
export const FAILURE_RETRY_DAYS = 7;
export const MAX_TRACKED_FAILURES = 500;
const PAGE_PASSES = 8;
const PURGEABLE_KINDS = DRIVE_PAGE_KINDS.filter((k) => k !== "Form");

type Failures = Record<string, string>;

async function readFailures(now: Date): Promise<Failures> {
  const row = await prisma.scheduledJob.findUnique({ where: { name: DRIVE_TRASH_PURGE_JOB }, select: { state: true } });
  const raw = (row?.state as { failed?: unknown } | null)?.failed;
  if (!raw || typeof raw !== "object") return {};
  const since = now.getTime() - FAILURE_RETRY_DAYS * DAY_MS;
  const kept: Failures = {};
  for (const [id, at] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof at === "string" && new Date(at).getTime() > since) kept[id] = at;
  }
  return kept;
}

async function writeFailures(failures: Failures) {
  const newest = Object.entries(failures)
    .sort((a, b) => b[1].localeCompare(a[1]))
    .slice(0, MAX_TRACKED_FAILURES);
  await prisma.scheduledJob.updateMany({
    where: { name: DRIVE_TRASH_PURGE_JOB },
    data: { state: { failed: Object.fromEntries(newest) } satisfies Prisma.InputJsonObject },
  });
}

/**
 * Deletes Drive items that have sat in the trash past the retention period:
 * files first, then pages from the leaves up, so a folder goes once everything
 * inside it has. Forms and Drive roots are never touched, and a folder that
 * still holds a form or a live item stays. Each tick handles at most
 * `batchSize` items; the next tick carries on, and a repeat run finds nothing
 * new to do. An item that fails is skipped for a week, so one stuck item at the
 * front of the queue cannot starve the rest.
 */
export async function runDriveTrashPurge(ctx: JobContext): Promise<JobResult> {
  const cutoff = new Date(ctx.now.getTime() - ctx.settings.days * DAY_MS);
  let budget = ctx.settings.batchSize;
  let purged = 0;
  let failed = 0;
  const failures = await readFailures(ctx.now);
  const before = JSON.stringify(failures);
  const skip = Object.keys(failures);
  const markFailed = (id: string) => {
    failures[id] = ctx.now.toISOString();
    failed += 1;
  };

  const files = await prisma.projectFile.findMany({
    where: { archivedAt: { lt: cutoff }, ...(skip.length ? { id: { notIn: skip } } : {}) },
    orderBy: [{ archivedAt: "asc" }, { id: "asc" }],
    take: budget,
    select: { id: true },
  });
  for (const file of files) {
    try {
      await purgeFile({ fileId: file.id, actorId: null });
      purged += 1;
    } catch (err) {
      markFailed(file.id);
      console.error("drive-trash-purge: file", file.id, err);
    }
  }
  budget -= files.length;

  for (let pass = 0; pass < PAGE_PASSES && budget > 0; pass++) {
    const leaves = await prisma.page.findMany({
      where: {
        archivedAt: { lt: cutoff },
        kind: { in: PURGEABLE_KINDS },
        children: { none: {} },
        ...(skip.length ? { id: { notIn: skip } } : {}),
      },
      orderBy: [{ archivedAt: "asc" }, { id: "asc" }],
      take: budget,
      select: { id: true, folderType: true },
    });
    const filed = new Set(
      leaves.length
        ? (
            await prisma.projectFile.findMany({
              where: { folderPageId: { in: leaves.map((l) => l.id) } },
              select: { folderPageId: true },
              distinct: ["folderPageId"],
            })
          ).map((f) => f.folderPageId)
        : [],
    );
    const ready = leaves.filter((l) => !isRoot(l) && !filed.has(l.id));
    if (ready.length === 0) break;
    for (const page of ready) {
      try {
        await purgePage({ pageId: page.id, actorId: null });
        purged += 1;
      } catch (err) {
        markFailed(page.id);
        console.error("drive-trash-purge: page", page.id, err);
      }
    }
    budget -= leaves.length;
  }

  if (JSON.stringify(failures) !== before) await writeFailures(failures);

  return { items: purged, ...(failed > 0 ? { note: `${failed} could not be deleted` } : {}) };
}
