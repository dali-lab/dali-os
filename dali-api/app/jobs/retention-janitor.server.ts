import { prisma, Prisma } from "~/lib/db.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { CREDENTIAL_EVENT_TYPES } from "~/lib/outbound-keys.server";
import { encryptStoredSenderTokens } from "~/lib/gmail-integration.server";
import { purgeExpiredRecordings } from "~/calendar/lib/meeting-recording.server";

const OUTBOUND_PAYLOAD_STRIP_HOURS = 24;

// Reminder jobs only look at a window around `now`, so pruning old ledger rows can't resurrect a reminder.

export async function runRetentionJanitor({
  now,
  settings,
}: JobContext): Promise<JobResult> {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - settings.retentionMonths);

  const notifications = await prisma.notification.deleteMany({
    where: { readAt: { not: null }, createdAt: { lt: cutoff } },
  });
  const taskReminders = await prisma.taskReminder.deleteMany({
    where: {
      OR: [
        { sentAt: { lt: cutoff } },
        { sentAt: null, dueAtSnapshot: { lt: cutoff } },
      ],
    },
  });
  const meetingLogs = await prisma.meetingReminderLog.deleteMany({
    where: { sentAt: { lt: cutoff } },
  });

  const transcriptCutoff = new Date(now);
  transcriptCutoff.setDate(transcriptCutoff.getDate() - settings.meetingTranscriptDays);
  const meetingRecordings = await purgeExpiredRecordings(transcriptCutoff);

  const payloadCutoff = new Date(now.getTime() - OUTBOUND_PAYLOAD_STRIP_HOURS * 3_600_000);
  const outboundStripped = await prisma.outboundMessage.updateMany({
    where: {
      status: "Sent",
      sentAt: { lt: payloadCutoff },
      OR: [{ bodyHtml: { not: null } }, { attachments: { not: Prisma.DbNull } }],
    },
    data: {
      bodyHtml: null,
      bodyText: null,
      slackText: null,
      ics: null,
      attachments: Prisma.DbNull,
    },
  });
  const subjectsStripped = await prisma.outboundMessage.updateMany({
    where: {
      status: "Sent",
      sentAt: { lt: payloadCutoff },
      eventType: { in: CREDENTIAL_EVENT_TYPES },
      subject: { not: null },
    },
    data: { subject: null },
  });
  const outboundDeleted = await prisma.outboundMessage.deleteMany({
    where: { status: { in: ["Sent", "Canceled"] }, createdAt: { lt: cutoff } },
  });

  const jobRunCutoff = new Date(now.getTime() - settings.jobRunDays * 86_400_000);
  const jobRuns = await prisma.jobRun.deleteMany({ where: { startedAt: { lt: jobRunCutoff } } });

  const senderTokens = await encryptStoredSenderTokens();

  const recordingsCapped = meetingRecordings.capped;
  return {
    items:
      notifications.count +
      taskReminders.count +
      meetingLogs.count +
      meetingRecordings.count +
      outboundDeleted.count +
      jobRuns.count +
      senderTokens,
    note:
      `notifications=${notifications.count} taskReminders=${taskReminders.count} ` +
      `meetingLogs=${meetingLogs.count} meetingRecordings=${meetingRecordings.count} ` +
      `outboundStripped=${outboundStripped.count} subjectsStripped=${subjectsStripped.count} outboundDeleted=${outboundDeleted.count} ` +
      `jobRuns=${jobRuns.count}` +
      (senderTokens ? ` senderTokensEncrypted=${senderTokens}` : "") +
      (recordingsCapped ? "; recording purge hit its per-run limit, the rest goes next run" : ""),
  };
}
