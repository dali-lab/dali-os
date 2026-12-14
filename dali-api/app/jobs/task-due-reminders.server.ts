// Task deadline reminders: assignees hear a day before and at the moment a
// task is due (channels per their notification preferences; the registry
// defaults task.due_reminder to in-app + Slack DM).
//
// Two-phase, both idempotent:
//   claim — compute (task, user, kind, dueAtSnapshot) tuples whose window
//     contains `now` and createMany(skipDuplicates) into TaskReminder;
//     re-enqueueing an unchanged deadline is a no-op, a moved deadline
//     makes a fresh row and strands the old one (inert).
//   send — pick up unsent rows whose snapshot still matches the live task,
//     notify(), stamp sentAt. Crash between claim and send just means the
//     next tick re-picks the unsent row.
//
// Windows are catch-up style ([start, start+6h)): a machine gap can't
// permanently skip a reminder, and the copy is computed from the real dueAt
// so a late send still reads correctly.

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import {
  APPLICATION_TZ,
  formatInstantWithZoneLabel,
  resolveUserTimeZone,
  zonedDayEndUtc,
} from "~/lib/timezone";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { taskHref } from "~/lib/task-href";
import type { ReminderKind } from "~/generated/prisma/client";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// Catch-up bound: how long after its window opens a reminder may still fire.
const WINDOW_MS = 6 * HOUR_MS;
// Backpressure: max rows claimed/sent per tick (5-min interval → plenty).
const CAP = 200;

const OPEN_STATUSES = ["Todo", "InProgress", "InReview"] as const;

export type DueTuple = {
  taskId: string;
  userId: string;
  kind: ReminderKind;
  dueAtSnapshot: Date;
};

// dueAt is a date-only value stored as UTC midnight of the due day (the
// timeline's convention — see timeline-days.ts). The moment a task is actually
// "due" is the end of that calendar day in the lab's timezone, which is what
// the reminder windows fire against and what the copy reads.
function deadlineInstant(dueAt: Date): Date {
  return zonedDayEndUtc(
    dueAt.getUTCFullYear(),
    dueAt.getUTCMonth() + 1,
    dueAt.getUTCDate(),
    APPLICATION_TZ,
  );
}

function windowContains(kind: ReminderKind, now: Date, dueAt: Date): boolean {
  const deadline = deadlineInstant(dueAt).getTime();
  const start = kind === "DayBefore" ? deadline - DAY_MS : deadline;
  return now.getTime() >= start && now.getTime() < start + WINDOW_MS;
}

export function computeDueReminders(
  now: Date,
  tasks: { id: string; dueAt: Date; assigneeIds: string[]; dueAtDefault?: boolean }[],
): DueTuple[] {
  const tuples: DueTuple[] = [];
  for (const task of tasks) {
    for (const kind of ["DayBefore", "AtDeadline"] as const) {
      if (kind === "AtDeadline" && task.dueAtDefault) continue;
      if (!windowContains(kind, now, task.dueAt)) continue;
      for (const userId of task.assigneeIds) {
        tuples.push({ taskId: task.id, userId, kind, dueAtSnapshot: task.dueAt });
      }
    }
  }
  return tuples;
}

export async function runTaskDueReminders({ now }: JobContext): Promise<JobResult> {
  // Claim. The dueAt bound keeps the scan tiny. dueAt is UTC midnight of the
  // due day but the deadline is ~28h later (end of that day in ET), so a row
  // whose window contains `now` has dueAt roughly 4–35h in the past; the bounds
  // below cover that with margin for DST and the 6h catch-up.
  const tasks = await prisma.task.findMany({
    where: {
      dueAt: {
        gte: new Date(now.getTime() - 40 * HOUR_MS),
        lte: new Date(now.getTime() + 4 * HOUR_MS),
      },
      status: { in: [...OPEN_STATUSES] },
      project: { kind: { not: "AlumniOutreach" } },
    },
    select: { id: true, dueAt: true, dueAtDefault: true, assignees: { select: { userId: true } } },
  });
  const tuples = computeDueReminders(
    now,
    tasks.map((t) => ({
      id: t.id,
      dueAt: t.dueAt!,
      assigneeIds: t.assignees.map((a) => a.userId),
      dueAtDefault: t.dueAtDefault,
    })),
  ).slice(0, CAP);
  if (tuples.length > 0) {
    await prisma.taskReminder.createMany({ data: tuples, skipDuplicates: true });
  }

  // Send. The dueAtSnapshot bound ages inert rows (moved deadlines) out of
  // the scan — that's what the [sentAt, dueAtSnapshot] index is for.
  const pending = await prisma.taskReminder.findMany({
    where: {
      sentAt: null,
      dueAtSnapshot: {
        gte: new Date(now.getTime() - 40 * HOUR_MS),
        lte: new Date(now.getTime() + 4 * HOUR_MS),
      },
    },
    include: {
      task: {
        select: {
          title: true,
          dueAt: true,
          dueAtDefault: true,
          status: true,
          projectId: true,
          project: { select: { kind: true } },
          assignees: { select: { userId: true } },
        },
      },
    },
    take: CAP,
  });

  // Resolve each recipient's display zone once so "Due …" reads in their own
  // local time (with a zone label), not a hardcoded ET.
  const tzRows = await prisma.user.findMany({
    where: { id: { in: Array.from(new Set(pending.map((p) => p.userId))) } },
    select: { id: true, timeZone: true },
  });
  const tzByUser = new Map(tzRows.map((r) => [r.id, resolveUserTimeZone(r)]));

  const failures = jobFailures("task-due-reminders");
  let sent = 0;
  for (const reminder of pending) {
    const task = reminder.task;
    const stillValid =
      task.dueAt !== null &&
      !(reminder.kind === "AtDeadline" && task.dueAtDefault) &&
      task.dueAt.getTime() === reminder.dueAtSnapshot.getTime() &&
      (OPEN_STATUSES as readonly string[]).includes(task.status) &&
      task.assignees.some((a) => a.userId === reminder.userId) &&
      windowContains(reminder.kind, now, task.dueAt);
    if (!stillValid) continue; // inert (moved/closed/unassigned) — never sends

    const when = formatInstantWithZoneLabel(
      deadlineInstant(task.dueAt!),
      tzByUser.get(reminder.userId) ?? APPLICATION_TZ,
    );
    try {
      await notify({
        eventType: "task.due_reminder",
        message:
          reminder.kind === "DayBefore"
            ? {
                copyKey: "task.due_tomorrow" as const,
                vars: { itemTitle: task.title, when },
                link: taskHref({ id: reminder.taskId, projectId: task.projectId, projectKind: task.project?.kind }),
                dueAt: task.dueAt,
              }
            : {
                copyKey: "task.due_now" as const,
                vars: { itemTitle: task.title, when },
                link: taskHref({ id: reminder.taskId, projectId: task.projectId, projectKind: task.project?.kind }),
                dueAt: task.dueAt,
              },
        recipients: [{ userId: reminder.userId, dedupKey: `task-due:${reminder.id}` }],
      });
      await prisma.taskReminder.update({
        where: { id: reminder.id },
        data: { sentAt: now },
      });
      sent += 1;
    } catch (err) {
      failures.record(`reminder ${reminder.id}`, err);
    }
  }

  return { items: sent, ...failures.result() };
}
