import { prisma } from "~/lib/db.server";
import { walletTokensConfigured } from "~/wallet/lib/wallet-token.server";
import { getAttendanceCaps, isP3MentorOnProject, type AttendanceCaps } from "~/calendar/lib/attendance-access.server";
import type { AttendanceStatus } from "~/calendar/lib/attendance-summary";
import { loadAttendancePanel } from "~/calendar/lib/attendance-panel.server";
import { ensureOccurrenceRoster, resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { tracksAttendance, type Occurrence } from "~/calendar/lib/meeting-occurrences";
import {
  PROMPT_EARLY_TOLERANCE_MS,
  needsMarking,
  promptAskAt,
  type AttendancePromptPayload,
  type PromptClaim,
  type PromptRank,
} from "~/calendar/lib/attendance-prompt";

const MEETING_SELECT = {
  id: true,
  title: true,
  status: true,
  organizerId: true,
  projectId: true,
  participantUserIds: true,
  optionalUserIds: true,
  meetingType: true,
  notebookId: true,
  attendanceMode: true,
  selectedAt: true,
  createdAt: true,
  durationMinutes: true,
  recurrenceRule: true,
  externalEventId: true,
} as const;

type PromptMeeting = NonNullable<Awaited<ReturnType<typeof findMeeting>>>;

function findMeeting(meetingId: string) {
  return prisma.scheduledMeeting.findUnique({ where: { id: meetingId }, select: MEETING_SELECT });
}

export type PromptContext = { meeting: PromptMeeting; occ: Occurrence; caps: AttendanceCaps; rank: PromptRank };
type Context = PromptContext;

export type PromptContextResult =
  | { kind: "ok"; ctx: Context }
  | { kind: "not_found" }
  | { kind: "forbidden" }
  | { kind: "self_check_in" };

async function isCancelled(meeting: PromptMeeting, occ: Occurrence): Promise<boolean> {
  if (meeting.status === "Cancelled") return true;
  const ex = await prisma.meetingException.findFirst({
    where: { scheduledMeetingId: meeting.id, originalStart: occ.originalStart, cancelled: true },
    select: { id: true },
  });
  return ex !== null;
}

export async function promptRankFor(
  userId: string,
  meeting: { organizerId: string; projectId: string | null },
  caps: AttendanceCaps,
  request?: Request,
): Promise<PromptRank | null> {
  if (!caps.canMark) return null;
  if (caps.isOrganizer) return "organizer";
  if (meeting.projectId && (await isP3MentorOnProject(userId, meeting.projectId, request))) return "mentor";
  return "marker";
}

export async function loadPromptContext(
  auth: { user: { sub: string } },
  meetingId: string,
  occurrence: Date | null,
  request?: Request,
): Promise<PromptContextResult> {
  const meeting = await findMeeting(meetingId);
  if (!meeting || !tracksAttendance(meeting)) return { kind: "not_found" };
  const caps = await getAttendanceCaps(auth, meeting, { request });
  const rank = await promptRankFor(auth.user.sub, meeting, caps, request);
  if (!rank) return { kind: "forbidden" };
  if (meeting.attendanceMode === "SelfCheckIn") return { kind: "self_check_in" };
  const occ = await resolveMeetingOccurrence(meeting, occurrence);
  if (await isCancelled(meeting, occ)) return { kind: "not_found" };
  return { kind: "ok", ctx: { meeting, occ, caps, rank } };
}

async function currentClaim(ctx: Context, viewerId: string): Promise<PromptClaim> {
  const row = await prisma.meetingReminderLog.findFirst({
    where: {
      scheduledMeetingId: ctx.meeting.id,
      occurrenceStart: ctx.occ.originalStart,
      userId: ctx.meeting.organizerId,
      kind: "AttendancePrompt",
    },
    select: { claimedByUserId: true },
  });
  if (!row) return "none";
  return row.claimedByUserId === viewerId ? "mine" : "taken";
}

export async function attendancePromptPayload(
  ctx: Context,
  viewerId: string,
  now: Date = new Date(),
): Promise<AttendancePromptPayload> {
  await ensureOccurrenceRoster(ctx.meeting, ctx.occ.originalStart);
  const [panel, claim] = await Promise.all([
    loadAttendancePanel({ meeting: ctx.meeting, occurrence: ctx.occ, viewerId, caps: ctx.caps, now }),
    currentClaim(ctx, viewerId),
  ]);
  return {
    serverNow: now.toISOString(),
    rank: ctx.rank,
    askAt: promptAskAt(ctx.occ.start, ctx.rank).toISOString(),
    canScan: ctx.meeting.projectId !== null && walletTokensConfigured(),
    claim,
    panel,
  };
}

export type ClaimResult =
  | { kind: "claimed" }
  | { kind: "taken" }
  | { kind: "too_early"; askAt: Date }
  | { kind: "over" }
  | { kind: "all_marked" };

export async function claimAttendancePrompt(ctx: Context, viewerId: string, now: Date = new Date()): Promise<ClaimResult> {
  const askAt = promptAskAt(ctx.occ.start, ctx.rank);
  if (now.getTime() < askAt.getTime() - PROMPT_EARLY_TOLERANCE_MS) return { kind: "too_early", askAt };
  if (now.getTime() >= ctx.occ.end.getTime()) return { kind: "over" };

  const existing = await currentClaim(ctx, viewerId);
  if (existing === "mine") return { kind: "claimed" };
  if (existing === "taken") return { kind: "taken" };

  const [rows, pending] = await Promise.all([
    prisma.meetingAttendance.findMany({
      where: { scheduledMeetingId: ctx.meeting.id, occurrenceStart: ctx.occ.originalStart },
      select: { userId: true, status: true },
    }),
    prisma.meetingExcuseRequest.findMany({
      where: { scheduledMeetingId: ctx.meeting.id, occurrenceStart: ctx.occ.originalStart, state: "Pending" },
      select: { userId: true },
    }),
  ]);
  const optional = new Set(ctx.meeting.optionalUserIds);
  const byUser = new Map<string, AttendanceStatus | null>();
  for (const id of [...ctx.meeting.participantUserIds, ctx.meeting.organizerId]) byUser.set(id, null);
  for (const r of rows) byUser.set(r.userId, r.status);
  const roster = [...byUser].map(([userId, status]) => ({ userId, status, optional: optional.has(userId) }));
  if (!needsMarking(roster, pending.map((p) => p.userId))) return { kind: "all_marked" };

  const { count } = await prisma.meetingReminderLog.createMany({
    data: [
      {
        scheduledMeetingId: ctx.meeting.id,
        occurrenceStart: ctx.occ.originalStart,
        userId: ctx.meeting.organizerId,
        kind: "AttendancePrompt",
        claimedByUserId: viewerId,
        sentAt: now,
      },
    ],
    skipDuplicates: true,
  });
  if (count === 1) return { kind: "claimed" };
  return (await currentClaim(ctx, viewerId)) === "mine" ? { kind: "claimed" } : { kind: "taken" };
}
