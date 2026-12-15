import type { JobContext, JobResult } from "~/jobs/registry";
import { prisma } from "~/lib/db.server";
import { DRIVE_PAGE_KINDS } from "~/drive/lib/drive.server";
import { isRoot } from "~/drive/lib/drive-roots";
import { purgePage } from "~/drive/lib/page-trash.server";
import { purgeFile } from "~/drive/lib/file-lifecycle.server";
import { jobFailures } from "~/lib/job-failures.server";
import { deleteObjects } from "~/lib/s3.server";
import { readRecentFailures, writeRecentFailures } from "~/lib/job-failure-memory.server";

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
const OBJECT_PREFIX = "object:";

async function retryLeftoverObjects(keys: string[]): Promise<{ deleted: string[]; error?: unknown }> {
  if (keys.length === 0) return { deleted: [] };
  const stillUsed = new Set(
    (await prisma.projectFileVersion.findMany({ where: { s3Key: { in: keys } }, select: { s3Key: true } })).map(
      (v) => v.s3Key,
    ),
  );
  const orphaned = keys.filter((k) => !stillUsed.has(k));
  try {
    await deleteObjects(orphaned);
    return { deleted: keys };
  } catch (error) {
    return { deleted: keys.filter((k) => stillUsed.has(k)), error };
  }
}

export async function runDriveTrashPurge(ctx: JobContext): Promise<JobResult> {
  const cutoff = new Date(ctx.now.getTime() - ctx.settings.days * DAY_MS);
  let budget = ctx.settings.batchSize;
  let purged = 0;
  const errors = jobFailures(DRIVE_TRASH_PURGE_JOB);
  const failures = await readRecentFailures(DRIVE_TRASH_PURGE_JOB, ctx.now, FAILURE_RETRY_DAYS);
  const before = JSON.stringify(failures);
  const skip = Object.keys(failures).filter((k) => !k.startsWith(OBJECT_PREFIX));
  const markFailed = (id: string, label: string, err: unknown) => {
    failures[id] = ctx.now.toISOString();
    errors.record(label, err);
  };

  const leftover = Object.keys(failures)
    .filter((k) => k.startsWith(OBJECT_PREFIX))
    .map((k) => k.slice(OBJECT_PREFIX.length));
  const retried = await retryLeftoverObjects(leftover);
  for (const key of retried.deleted) delete failures[OBJECT_PREFIX + key];
  if (retried.error) {
    for (const key of leftover) if (!retried.deleted.includes(key)) failures[OBJECT_PREFIX + key] = ctx.now.toISOString();
    errors.record(`${leftover.length - retried.deleted.length} stored objects left from earlier purges`, retried.error);
  }

  const files = await prisma.projectFile.findMany({
    where: { archivedAt: { lt: cutoff }, ...(skip.length ? { id: { notIn: skip } } : {}) },
    orderBy: [{ archivedAt: "asc" }, { id: "asc" }],
    take: budget,
    select: { id: true },
  });
  for (const file of files) {
    let result: Awaited<ReturnType<typeof purgeFile>>;
    try {
      result = await purgeFile({ fileId: file.id, actorId: null });
    } catch (err) {
      markFailed(file.id, `file ${file.id}`, err);
      continue;
    }
    if (await result.storageDeleted) {
      purged += 1;
      continue;
    }
    for (const key of result.objectKeys) failures[OBJECT_PREFIX + key] = ctx.now.toISOString();
    errors.record(`file ${file.id} stored objects`, new Error("could not delete from storage, retrying next run"));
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
        markFailed(page.id, `page ${page.id}`, err);
      }
    }
    budget -= leaves.length;
  }

  if (JSON.stringify(failures) !== before) await writeRecentFailures(DRIVE_TRASH_PURGE_JOB, failures, MAX_TRACKED_FAILURES);

  return {
    items: purged,
    ...errors.result(),
    ...(errors.count > 0 ? { note: `${errors.count} could not be deleted` } : {}),
  };
}
