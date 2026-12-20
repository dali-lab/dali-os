import { prisma } from "~/lib/db.server";
import { currentTerm, isCore, isProjectMember } from "~/lib/roles";

export type AttendanceCaps = {
  canMark: boolean;
  canSeeTimes: boolean;
  isCoreOrAdmin: boolean;
  isOrganizer: boolean;
};

type CapsMeeting = { organizerId: string; projectId: string | null };

export async function isP3MentorOnProject(userId: string, projectId: string, request?: Request): Promise<boolean> {
  const term = await currentTerm(request);
  if (!term) return false;
  const row = await prisma.projectAssignment.findFirst({
    where: { userId, projectId, termId: term.id, level: "P3" },
    select: { id: true },
  });
  return row !== null;
}

export async function getAttendanceCaps(
  auth: { user: { sub: string } },
  meeting: CapsMeeting,
  { request }: { request?: Request } = {},
): Promise<AttendanceCaps> {
  const userId = auth.user.sub;
  const isOrganizer = userId === meeting.organizerId;
  const [isCoreOrAdmin, projectMember, p3Mentor] = await Promise.all([
    isCore(userId, request),
    meeting.projectId ? isProjectMember(userId, meeting.projectId, request) : Promise.resolve(false),
    meeting.projectId ? isP3MentorOnProject(userId, meeting.projectId, request) : Promise.resolve(false),
  ]);
  return {
    canMark: isOrganizer || isCoreOrAdmin || projectMember,
    canSeeTimes: isOrganizer || isCoreOrAdmin || p3Mentor,
    isCoreOrAdmin,
    isOrganizer,
  };
}
