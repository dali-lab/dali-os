import { prisma } from "~/lib/db.server";

export type InterviewMode = "in-person" | "online";

export const INTERVIEW_MODE_HEADER = "X-Interview-Mode";

export function modeOfInterview(interview: { roomId: string | null }): InterviewMode {
  return interview.roomId ? "in-person" : "online";
}

export function modeForRound(roomCount: number): InterviewMode {
  return roomCount > 0 ? "in-person" : "online";
}

export async function roundRoomCount(cycleId: string, roundId: string): Promise<number> {
  const config = await prisma.interviewConfig.findUnique({
    where: { applicationCycleId_interviewRoundId: { applicationCycleId: cycleId, interviewRoundId: roundId } },
    select: { rooms: { where: { archivedAt: null }, select: { id: true } } },
  });
  return config?.rooms.length ?? 0;
}

const APPLICANT_INTERVIEW_SELECT = {
  id: true,
  status: true,
  startTime: true,
  endTime: true,
  interviewRoundId: true,
  domainApplicationId: true,
  roomId: true,
  room: { select: { id: true, name: true } },
  videoUrl: true,
  zoomJoinUrl: true,
  domainApplication: { select: { domainId: true, domain: { select: { name: true } } } },
} as const;

type ApplicantInterviewRow = {
  id: string;
  status: string;
  startTime: Date;
  endTime: Date;
  interviewRoundId: string;
  domainApplicationId: string;
  roomId: string | null;
  room: { id: string; name: string } | null;
  videoUrl: string | null;
  zoomJoinUrl: string | null;
  domainApplication: { domainId: string; domain: { name: string } };
};

export function toApplicantInterview(row: ApplicantInterviewRow) {
  return {
    id: row.id,
    status: row.status,
    startTime: row.startTime,
    endTime: row.endTime,
    interviewRoundId: row.interviewRoundId,
    domainApplicationId: row.domainApplicationId,
    domainId: row.domainApplication.domainId,
    domainName: row.domainApplication.domain.name,
    mode: modeOfInterview(row),
    room: row.room,
    meetingUrl: row.roomId ? null : (row.videoUrl ?? row.zoomJoinUrl ?? null),
  };
}

export type ApplicantInterview = ReturnType<typeof toApplicantInterview>;

export async function loadApplicantInterview(id: string): Promise<ApplicantInterview | null> {
  const row = await prisma.interview.findUnique({ where: { id }, select: APPLICANT_INTERVIEW_SELECT });
  return row ? toApplicantInterview(row) : null;
}

export async function findApplicantScheduledInterview(userId: string): Promise<ApplicantInterview | null> {
  const row = await prisma.interview.findFirst({
    where: { domainApplication: { application: { userId } }, status: "Scheduled" },
    select: APPLICANT_INTERVIEW_SELECT,
    orderBy: { startTime: "desc" },
  });
  return row ? toApplicantInterview(row) : null;
}

export const BOOKING_FAILED = "That time is no longer available. Pick another time.";
