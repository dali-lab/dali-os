import type { Prisma } from "~/generated/prisma/client";
import type { JobContext, JobResult } from "~/jobs/registry";
import { prisma } from "~/lib/db.server";
import { jobFailures } from "~/lib/job-failures.server";
import { notify } from "~/lib/notify.server";
import { classAddReminderKey } from "~/lib/outbound-keys.server";
import { getCoreAccessTermIds } from "~/lib/roles";
import { ACTIVE_LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import { APPLICATION_TZ, getZonedParts } from "~/lib/timezone";

const DAY_MS = 86_400_000;
const RECIPIENT_CHUNK = 200;
const MAX_RECIPIENTS_PER_TERM = 5_000;
const SEASON_NAMES: Record<string, string> = { W: "Winter", S: "Spring", X: "Summer", F: "Fall" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type ClassReminderStep = "7d" | "3d" | "start";

export function reminderStepFor(daysUntilStart: number): ClassReminderStep | null {
  if (daysUntilStart < 0 || daysUntilStart > 7) return null;
  if (daysUntilStart === 0) return "start";
  return daysUntilStart <= 3 ? "3d" : "7d";
}

export function reminderCopy(
  term: { code: string; startDate: Date },
  step: ClassReminderStep,
  daysUntilStart: number,
): { title: string; body: string } {
  const season = SEASON_NAMES[term.code.slice(-1)] ?? "The";
  const when = `${MONTHS[term.startDate.getUTCMonth()]} ${term.startDate.getUTCDate()}`;
  if (step === "start") {
    return { title: "Classes start today", body: `Add your ${term.code} classes so nobody books over them.` };
  }
  const title = `Add your ${term.code} classes`;
  const lead =
    step === "7d"
      ? `${season} term starts ${when}.`
      : `${season} term starts in ${daysUntilStart} ${daysUntilStart === 1 ? "day" : "days"}.`;
  return { title, body: `${lead} Add your classes so nobody books over them.` };
}

async function reminderAudience(termId: string): Promise<Prisma.UserWhereInput> {
  const coreTermIds = await getCoreAccessTermIds();
  return {
    daliMember: { isNot: null },
    memberClasses: { none: { termId } },
    classTermOptOuts: { none: { termId } },
    OR: [
      ACTIVE_LAB_MEMBER_WHERE,
      {
        membershipStatus: "Alumni",
        OR: [
          { adminMembership: { isNot: null } },
          ...(coreTermIds.length > 0 ? [{ coreAssignments: { some: { termId: { in: coreTermIds } } } }] : []),
        ],
      },
    ],
  };
}

export async function runClassReminders({ now }: JobContext): Promise<JobResult> {
  const today = getZonedParts(now, APPLICATION_TZ);
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);

  const terms = await prisma.term.findMany({
    where: {
      startDate: { gte: new Date(todayUtc - DAY_MS), lte: new Date(todayUtc + 8 * DAY_MS) },
    },
    select: { id: true, code: true, startDate: true },
  });

  const failures = jobFailures("class-reminders");
  let sent = 0;
  let termsReminded = 0;

  for (const term of terms) {
    const start = term.startDate;
    const daysUntil = Math.round(
      (Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()) - todayUtc) / DAY_MS,
    );
    const step = reminderStepFor(daysUntil);
    if (!step) continue;

    try {
      const catalog = await prisma.courseOffering.count({ where: { termId: term.id, level: { not: null } } });
      if (catalog === 0) continue;

      const users = await prisma.user.findMany({
        where: await reminderAudience(term.id),
        select: { id: true },
        take: MAX_RECIPIENTS_PER_TERM,
      });
      if (users.length === 0) continue;

      const { title, body } = reminderCopy(term, step, daysUntil);
      for (let i = 0; i < users.length; i += RECIPIENT_CHUNK) {
        const chunk = users.slice(i, i + RECIPIENT_CHUNK);
        try {
          const result = await notify({
            eventType: "class.add_reminder",
            message: {
              title,
              body,
              link: "/calendar?settings=classes",
              termId: term.id,
              dedupKey: classAddReminderKey(term.id, step),
            },
            recipients: chunk.map((u) => ({ userId: u.id })),
          });
          sent += result.inApp;
        } catch (err) {
          failures.record(`term ${term.code} ${step} reminders`, err);
        }
      }
      termsReminded += 1;
    } catch (err) {
      failures.record(`term ${term.code}`, err);
    }
  }

  return {
    items: sent,
    ...failures.result(),
    note: termsReminded > 0 ? `${termsReminded} term${termsReminded === 1 ? "" : "s"} reminded` : "no reminders due",
  };
}
