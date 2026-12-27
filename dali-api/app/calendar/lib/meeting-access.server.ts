import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";

type AccessMeeting = { id: string; organizerId: string; projectId: string | null };

export async function canManageMeeting(userId: string, meeting: AccessMeeting, request?: Request): Promise<boolean> {
  if (userId === meeting.organizerId) return true;
  const [core, projectMember] = await Promise.all([
    isCore(userId),
    meeting.projectId ? isProjectMember(userId, meeting.projectId, request) : Promise.resolve(false),
  ]);
  return core || projectMember;
}

export async function canViewMeeting(
  userId: string,
  meeting: AccessMeeting & { participantUserIds: string[]; attendeeUserIds?: string[] },
  request?: Request,
): Promise<boolean> {
  if (await canManageMeeting(userId, meeting, request)) return true;
  if (meeting.participantUserIds.includes(userId)) return true;
  if (meeting.attendeeUserIds) return meeting.attendeeUserIds.includes(userId);
  const row = await prisma.meetingAttendance.findFirst({
    where: { scheduledMeetingId: meeting.id, userId },
    select: { id: true },
  });
  return Boolean(row);
}
