import { prisma } from "~/lib/db.server";
import type { AdminAlertKey } from "~/admin/adminNav";
import { storedNeedsYouCount } from "~/lib/infra/needs-count.server";
import { jobHealth, needsAttention, type JobHealth } from "~/jobs/health";

export type AttentionItem = {
  key: string;
  severity: "red" | "amber";
  title: string;
  detail: string;
  where: string;
  to: string;
  action: string;
};

export type AdminAttention = {
  counts: Record<AdminAlertKey, number>;
  items: AttentionItem[];
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const JOB_ALERT: Record<"failing" | "warning" | "overdue", { severity: AttentionItem["severity"]; title: string }> = {
  failing: { severity: "red", title: "is failing" },
  warning: { severity: "amber", title: "had failures on its last run" },
  overdue: { severity: "amber", title: "has not run on schedule" },
};

function jobDetail(health: JobHealth, lastError: string | null, nextRunAt: Date | null): string {
  if (health === "overdue") {
    return nextRunAt
      ? `It was due at ${nextRunAt.toISOString().slice(0, 16).replace("T", " ")} UTC. The job runner may have stopped.`
      : "The job runner may have stopped.";
  }
  if (lastError) return `Last error: ${lastError.slice(0, 200)}`;
  return health === "warning" ? "Some of its work did not go through." : "Its last run ended in an error.";
}

export async function loadAdminAttention(now: Date = new Date()): Promise<AdminAttention> {
  const [dead, enabledJobs, infrastructure] = await Promise.all([
    prisma.outboundMessage.count({ where: { status: "Dead" } }),
    prisma.scheduledJob.findMany({
      where: { enabled: true },
      select: {
        name: true,
        enabled: true,
        intervalMinutes: true,
        nextRunAt: true,
        lockedUntil: true,
        lastStatus: true,
        lastError: true,
      },
      orderBy: { name: "asc" },
    }),
    storedNeedsYouCount(),
  ]);
  const flaggedJobs = enabledJobs
    .map((job) => ({ job, health: jobHealth(job, now) }))
    .filter(({ health }) => needsAttention(health));

  const items: AttentionItem[] = [];
  if (dead > 0) {
    items.push({
      key: "outbox-dead",
      severity: "red",
      title: `${plural(dead, "outbound message", "outbound messages")} failed permanently`,
      detail: "They ran out of retries, so the recipients have not been notified.",
      where: "Messaging · Outbox",
      to: "/admin/messaging/outbox?status=Dead",
      action: "Review",
    });
  }
  for (const { job, health } of flaggedJobs) {
    const alert = JOB_ALERT[health as keyof typeof JOB_ALERT];
    items.push({
      key: `job-${job.name}`,
      severity: alert.severity,
      title: `${job.name} ${alert.title}`,
      detail: jobDetail(health, job.lastError, job.nextRunAt),
      where: "Platform · Jobs",
      to: "/admin/platform/jobs",
      action: "Open job",
    });
  }

  return { counts: { messaging: dead, platform: flaggedJobs.length, infrastructure }, items };
}
