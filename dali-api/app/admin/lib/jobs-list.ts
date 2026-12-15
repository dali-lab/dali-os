import { needsAttention, type JobHealth } from "~/jobs/health";

export type JobFilter = "all" | "attention" | "paused";

const RANK: Record<JobHealth, number> = {
  failing: 0,
  overdue: 1,
  warning: 2,
  running: 3,
  ok: 4,
  never: 4,
  paused: 5,
};

export function matchesJobFilter(health: JobHealth, filter: JobFilter): boolean {
  if (filter === "attention") return needsAttention(health);
  if (filter === "paused") return health === "paused";
  return true;
}

export function matchesJobQuery(job: { name: string; description: string }, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || `${job.name} ${job.description}`.toLowerCase().includes(q);
}

export function sortJobs<T extends { name: string; health: JobHealth }>(jobs: readonly T[]): T[] {
  return [...jobs].sort((a, b) => RANK[a.health] - RANK[b.health] || a.name.localeCompare(b.name));
}

export function filterCounts(jobs: readonly { health: JobHealth }[]): Record<JobFilter, number> {
  return {
    all: jobs.length,
    attention: jobs.filter((j) => matchesJobFilter(j.health, "attention")).length,
    paused: jobs.filter((j) => matchesJobFilter(j.health, "paused")).length,
  };
}

export function formatInterval(minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? "Daily" : `Every ${minutes / 1440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? "Hourly" : `Every ${minutes / 60} hours`;
  return minutes === 1 ? "Every minute" : `Every ${minutes} min`;
}
