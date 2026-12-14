export type JobHealth = "running" | "paused" | "failing" | "warning" | "overdue" | "ok" | "never";

export type JobHealthRow = {
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: Date | null;
  lockedUntil: Date | null;
  lastStatus: "Success" | "Warning" | "Error" | null;
};

const MIN_OVERDUE_GRACE_MINUTES = 15;

export function isOverdue(row: JobHealthRow, now: Date): boolean {
  if (!row.enabled || !row.nextRunAt) return false;
  if (row.lockedUntil && row.lockedUntil > now) return false;
  const graceMs = Math.max(row.intervalMinutes, MIN_OVERDUE_GRACE_MINUTES) * 60_000;
  return now.getTime() - row.nextRunAt.getTime() > graceMs;
}

export function jobHealth(row: JobHealthRow, now: Date): JobHealth {
  if (row.lockedUntil && row.lockedUntil > now) return "running";
  if (!row.enabled) return "paused";
  if (row.lastStatus === "Error") return "failing";
  if (isOverdue(row, now)) return "overdue";
  if (row.lastStatus === "Warning") return "warning";
  return row.lastStatus === "Success" ? "ok" : "never";
}

export function needsAttention(health: JobHealth): boolean {
  return health === "failing" || health === "warning" || health === "overdue";
}

export function lastRunSummary(job: {
  lastItems: number | null;
  lastFailed: number | null;
  lastNote: string | null;
}): string | null {
  const parts: string[] = [];
  if (job.lastItems != null) parts.push(`${job.lastItems} done`);
  if (job.lastFailed) parts.push(`${job.lastFailed} failed`);
  if (job.lastNote) parts.push(job.lastNote);
  return parts.length > 0 ? parts.join(" · ") : null;
}
