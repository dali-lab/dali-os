import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";

const DAY_MS = 24 * 60 * 60 * 1000;

export type RecentFailures = Record<string, string>;

export async function readRecentFailures(jobName: string, now: Date, retryAfterDays: number): Promise<RecentFailures> {
  const row = await prisma.scheduledJob.findUnique({ where: { name: jobName }, select: { state: true } });
  const raw = (row?.state as { failed?: unknown } | null)?.failed;
  if (!raw || typeof raw !== "object") return {};
  const since = now.getTime() - retryAfterDays * DAY_MS;
  const kept: RecentFailures = {};
  for (const [id, at] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof at === "string" && new Date(at).getTime() > since) kept[id] = at;
  }
  return kept;
}

export async function writeRecentFailures(jobName: string, failures: RecentFailures, max: number): Promise<void> {
  const newest = Object.entries(failures)
    .sort((a, b) => b[1].localeCompare(a[1]))
    .slice(0, max);
  await prisma.scheduledJob.updateMany({
    where: { name: jobName },
    data: { state: { failed: Object.fromEntries(newest) } satisfies Prisma.InputJsonObject },
  });
}
