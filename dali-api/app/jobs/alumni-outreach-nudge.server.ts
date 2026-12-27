import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { notify } from "~/lib/notify.server";
import { taskHref } from "~/lib/task-href";
import { NUDGE_AFTER_DAYS } from "~/alumni/lib/outreach-model";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const DAY_MS = 86_400_000;
export const NUDGE_BATCH = 200;

export function nudgeCutoff(now: Date): Date {
  return new Date(now.getTime() - NUDGE_AFTER_DAYS * DAY_MS);
}

export function nudgeWhere(now: Date, lastContactedAtRef: unknown) {
  return {
    project: { kind: "AlumniOutreach" as const },
    status: "InProgress" as const,
    archivedAt: null,
    alumId: { not: null },
    assignees: { some: {} },
    lastContactedAt: { lte: nudgeCutoff(now) },
    OR: [{ nudgedAt: null }, { nudgedAt: { lt: lastContactedAtRef as Date } }],
  };
}

export async function runAlumniOutreachNudge({ now }: JobContext): Promise<JobResult> {
  const cards = await prisma.task.findMany({
    where: nudgeWhere(now, prisma.task.fields.lastContactedAt),
    orderBy: { lastContactedAt: "asc" },
    take: NUDGE_BATCH,
    select: {
      id: true,
      projectId: true,
      lastContactedAt: true,
      story: { select: { title: true } },
      alum: { select: { firstName: true, lastName: true } },
      assignees: { select: { userId: true } },
    },
  });

  const failures = jobFailures("alumni-outreach-nudge");
  let sent = 0;
  for (const card of cards) {
    try {
      await notify({
        eventType: "alumni.outreach_no_reply",
        message: {
          vars: {
            itemTitle: card.alum ? fullName(card.alum) : "An alum",
            contextName: card.story?.title ?? "this role",
          },
          link: taskHref({ id: card.id, projectId: card.projectId, projectKind: "AlumniOutreach" }),
          dedupKey: `alumni-outreach-nudge:${card.id}:${card.lastContactedAt?.toISOString()}`,
        },
        recipients: card.assignees.map((a) => ({ userId: a.userId })),
      });
      await prisma.task.update({ where: { id: card.id }, data: { nudgedAt: now } });
      sent += 1;
    } catch (err) {
      failures.record(`card ${card.id}`, err);
    }
  }
  return { items: sent, ...failures.result() };
}
