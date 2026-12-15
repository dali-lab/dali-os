// Fires ScheduledAnnouncement rows whose sendAt has passed, through the same
// shared fan-out the composer uses. The row's sentAt is CAS-claimed BEFORE
// fanning out: for a lab-wide blast a rare drop beats a double-send. A fire
// that then fails (audience resolves empty, form got unpublished) records
// lastError on the claimed row — visible in the composer's scheduled list —
// and deliberately does NOT send; the admin re-composes.

import { logError } from "~/lib/log.server";
import { prisma } from "~/lib/db.server";
import { sendAnnouncement } from "~/lib/announcements.server";
import { recordAnnouncementSent } from "~/lib/announcement-records.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const BATCH = 20;

export async function runScheduledAnnouncements({ now }: JobContext): Promise<JobResult> {
  const due = await prisma.scheduledAnnouncement.findMany({
    where: { sentAt: null, canceledAt: null, sendAt: { lte: now } },
    orderBy: { sendAt: "asc" },
    take: BATCH,
  });

  const failures = jobFailures("scheduled-announcements");
  let fired = 0;
  for (const row of due) {
    const claimed = await prisma.scheduledAnnouncement.updateMany({
      where: { id: row.id, sentAt: null, canceledAt: null },
      data: { sentAt: now },
    });
    if (claimed.count === 0) continue; // raced with another machine or a cancel

    try {
      const input = {
        createdByUserId: row.createdByUserId,
        title: row.title,
        body: row.body,
        bodyHtml: row.bodyHtml,
        link: row.link,
        kind: row.kind,
        isTodo: row.isTodo,
        dueAt: row.dueAt,
        formId: row.formId,
        ccDartmouth: row.ccDartmouth,
        allMembers: row.allMembers,
        groupIds: row.groupIds,
        userIds: row.userIds,
      };
      const result = await sendAnnouncement({ ...input, announcementId: row.id });
      if (result.ok) {
        await recordAnnouncementSent(row.id, result.count, input, null);
        fired += 1;
      } else {
        await prisma.scheduledAnnouncement.update({
          where: { id: row.id },
          data: { lastError: result.error },
        });
        failures.record(`announcement ${row.id}`, result.error);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await prisma.scheduledAnnouncement
        .update({ where: { id: row.id }, data: { lastError: message.slice(0, 1000) } })
        .catch((e) => logError("jobs.scheduled-announcement.record-error", e, { id: row.id }));
      failures.record(`announcement ${row.id}`, err);
    }
  }

  return { items: fired, ...failures.result() };
}
