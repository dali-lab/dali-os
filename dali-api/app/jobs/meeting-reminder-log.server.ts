import type { MeetingReminderKind } from "~/generated/prisma/enums";
import { prisma } from "~/lib/db.server";
import type { NotifyResult } from "~/lib/notify.server";
import { meetingReminderKey } from "~/lib/outbound-keys.server";

export type MeetingReminderClaim = {
  scheduledMeetingId: string;
  occurrenceStart: Date;
  userId: string;
  kind: MeetingReminderKind;
};

export async function claimMeetingReminder(claim: MeetingReminderClaim): Promise<boolean> {
  try {
    await prisma.meetingReminderLog.create({ data: claim });
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return false;
    throw err;
  }
}

export async function releaseMeetingReminder(claim: MeetingReminderClaim): Promise<void> {
  try {
    await prisma.meetingReminderLog.deleteMany({ where: claim });
  } catch (err) {
    console.error(`[jobs] could not release meeting reminder claim ${claimLabel(claim)}:`, err);
  }
}

export function claimLabel(claim: MeetingReminderClaim): string {
  return `${claim.scheduledMeetingId}/${claim.occurrenceStart.toISOString()}/${claim.userId}`;
}

export function claimDedupKey(claim: MeetingReminderClaim): string {
  return meetingReminderKey(claim.kind, claim.scheduledMeetingId, claim.occurrenceStart);
}

export function reachedSomeone(result: NotifyResult): boolean {
  return result.inApp + result.emailed + result.slackDmed > 0;
}

export async function sendClaimed(
  claim: MeetingReminderClaim,
  send: (dedupKey: string) => Promise<NotifyResult>,
): Promise<"sent" | "muted" | "taken"> {
  if (!(await claimMeetingReminder(claim))) return "taken";
  try {
    return reachedSomeone(await send(claimDedupKey(claim))) ? "sent" : "muted";
  } catch (err) {
    await releaseMeetingReminder(claim);
    throw err;
  }
}
