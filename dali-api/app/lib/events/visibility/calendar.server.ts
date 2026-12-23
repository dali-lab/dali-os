import { prisma } from "~/lib/db.server";
import { canViewMeeting } from "~/calendar/lib/meeting-access.server";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { canReadRecording } from "~/calendar/lib/meeting-recording.server";
import type { VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";

const MEETING_ACCESS_SELECT = { id: true, organizerId: true, projectId: true, participantUserIds: true } as const;

export const CALENDAR_VISIBILITY = {
  "calendar-meeting": async (event, viewer, request) => {
    const meeting = await prisma.scheduledMeeting.findUnique({
      where: { id: event.entityId },
      select: MEETING_ACCESS_SELECT,
    });
    return meeting !== null && canViewMeeting(viewer.userId, meeting, request);
  },
  "calendar-attendance": keyedBy(["meetingId", "userId"], async (event, viewer, request) => {
    const data = event.data as { meetingId?: unknown; userId?: unknown } | null;
    if (typeof data?.userId === "string" && data.userId === viewer.userId) return true;
    if (typeof data?.meetingId !== "string") return false;
    const meeting = await prisma.scheduledMeeting.findUnique({
      where: { id: data.meetingId },
      select: MEETING_ACCESS_SELECT,
    });
    if (!meeting) return false;
    return (await getAttendanceCaps({ user: { sub: viewer.userId } }, meeting, { request })).canSeeTimes;
  }),
  "calendar-recording": keyedBy(["ownerId"], async (event, viewer) => {
    const recording = await prisma.meetingRecording.findUnique({
      where: { id: event.entityId },
      select: { userId: true, documentName: true },
    });
    if (recording) return (await canReadRecording(recording, viewer.userId)) !== null;
    const ownerId = (event.data as { ownerId?: unknown } | null)?.ownerId;
    return typeof ownerId === "string" && ownerId === viewer.userId;
  }),
  "calendar-proposal": async (event, viewer) => {
    const proposal = await prisma.meetingTimeProposal.findUnique({
      where: { id: event.entityId },
      select: { proposedByUserId: true, meeting: { select: { organizerId: true } } },
    });
    if (!proposal) return false;
    return proposal.proposedByUserId === viewer.userId || proposal.meeting.organizerId === viewer.userId;
  },
} as const satisfies Record<string, VisibilityRule>;
