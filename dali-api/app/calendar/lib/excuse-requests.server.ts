import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { formatInTimeZone, resolveUserTimeZone } from "~/lib/timezone";
import { resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { changeWindowEndsAt } from "~/calendar/lib/attendance-summary";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { publishAttendanceChange } from "~/calendar/lib/attendance-events.server";
import type { Occurrence } from "~/calendar/lib/meeting-occurrences";
import type { Prisma } from "~/generated/prisma/client";
import { EXCUSE_REASON_MAX, type ExcuseRequestState } from "~/components/meeting/attendance/excuse-requests";

export { EXCUSE_REASON_MAX, type ExcuseRequestState };

export type ExcuseRequestView = {
  id: string;
  userId: string;
  name: string;
  reason: string;
  state: ExcuseRequestState;
  occurrenceStart: string;
  createdAt: string;
};

export type ExcuseResult =
  | { kind: "ok"; request: ExcuseRequestView }
  | { kind: "not_found" }
  | { kind: "forbidden"; error: string }
  | { kind: "invalid"; error: string }
  | { kind: "window_closed"; endsAt: Date }
  | { kind: "already_decided"; state: ExcuseRequestState };

const MEETING_SELECT = {
  id: true,
  title: true,
  status: true,
  organizerId: true,
  participantUserIds: true,
  optionalUserIds: true,
  selectedAt: true,
  createdAt: true,
  durationMinutes: true,
  recurrenceRule: true,
  externalEventId: true,
} as const;

type RequestMeeting = Prisma.ScheduledMeetingGetPayload<{ select: typeof MEETING_SELECT }>;

const REQUEST_SELECT = {
  id: true,
  scheduledMeetingId: true,
  occurrenceStart: true,
  userId: true,
  reason: true,
  state: true,
  createdAt: true,
  user: { select: { firstName: true, lastName: true } },
} as const;

type RequestRow = Prisma.MeetingExcuseRequestGetPayload<{ select: typeof REQUEST_SELECT }>;

const fullName = (u: { firstName: string | null; lastName: string | null } | null) =>
  `${u?.firstName ?? ""} ${u?.lastName ?? ""}`.trim() || "Someone";

function toView(row: RequestRow): ExcuseRequestView {
  return {
    id: row.id,
    userId: row.userId,
    name: fullName(row.user),
    reason: row.reason,
    state: row.state,
    occurrenceStart: row.occurrenceStart.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

async function occurrenceCancelled(meeting: RequestMeeting, occ: Occurrence): Promise<boolean> {
  if (meeting.status === "Cancelled") return true;
  const ex = await prisma.meetingException.findFirst({
    where: { scheduledMeetingId: meeting.id, originalStart: occ.originalStart, cancelled: true },
    select: { id: true },
  });
  return ex !== null;
}

async function zoneOf(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { timeZone: true } });
  return resolveUserTimeZone(user);
}

const dayLabel = (at: Date, tz: string) =>
  formatInTimeZone(at, tz, { weekday: "short", month: "short", day: "numeric" });

export async function createExcuseRequest(args: {
  meetingId: string;
  occurrenceStart: Date | null;
  userId: string;
  reason: string;
  now?: Date;
}): Promise<ExcuseResult> {
  const now = args.now ?? new Date();
  const reason = args.reason.trim();
  if (!reason) return { kind: "invalid", error: "Add a reason." };
  if (reason.length > EXCUSE_REASON_MAX) {
    return { kind: "invalid", error: `Keep it under ${EXCUSE_REASON_MAX} characters.` };
  }

  const meeting = await prisma.scheduledMeeting.findUnique({ where: { id: args.meetingId }, select: MEETING_SELECT });
  if (!meeting) return { kind: "not_found" };
  if (meeting.organizerId === args.userId || !meeting.participantUserIds.includes(args.userId)) {
    return { kind: "forbidden", error: "Only invited guests can say they can’t make it." };
  }
  if (meeting.optionalUserIds.includes(args.userId)) {
    return { kind: "invalid", error: "You’re optional for this meeting, so there’s no need to ask." };
  }

  const occ = await resolveMeetingOccurrence(meeting, args.occurrenceStart);
  if (await occurrenceCancelled(meeting, occ)) return { kind: "invalid", error: "This meeting is cancelled." };
  if (now.getTime() >= occ.start.getTime()) return { kind: "invalid", error: "This meeting has already started." };

  const key = { scheduledMeetingId: meeting.id, occurrenceStart: occ.originalStart, userId: args.userId };
  const attendance = await prisma.meetingAttendance.findUnique({
    where: { scheduledMeetingId_occurrenceStart_userId: key },
    select: { status: true },
  });
  if (attendance?.status === "Excused") return { kind: "invalid", error: "You’re already excused." };

  const existing = await prisma.meetingExcuseRequest.findFirst({
    where: { ...key, state: "Pending" },
    select: { id: true },
  });
  if (existing) {
    const row = await prisma.meetingExcuseRequest.update({
      where: { id: existing.id },
      data: { reason },
      select: REQUEST_SELECT,
    });
    publishAttendanceChange(meeting.id);
    return { kind: "ok", request: toView(row) };
  }

  let row: RequestRow;
  try {
    row = await prisma.meetingExcuseRequest.create({ data: { ...key, reason }, select: REQUEST_SELECT });
  } catch (err) {
    if ((err as { code?: string })?.code !== "P2002") throw err;
    const raced = await prisma.meetingExcuseRequest.findFirst({ where: { ...key, state: "Pending" }, select: REQUEST_SELECT });
    if (!raced) throw err;
    return { kind: "ok", request: toView(raced) };
  }
  publishAttendanceChange(meeting.id);

  const tz = await zoneOf(meeting.organizerId);
  await notify({
    eventType: "meeting.excuse_requested",
    createdByUserId: args.userId,
    message: {
      title: `${fullName(row.user)} can’t make ${meeting.title} on ${dayLabel(occ.start, tz)}`,
      body: `“${reason}”`,
      link: meetingOccurrenceHref(meeting.id, occ.originalStart.toISOString()),
    },
    recipients: [{ userId: meeting.organizerId }],
  });
  return { kind: "ok", request: toView(row) };
}

export async function withdrawExcuseRequest(args: {
  meetingId: string;
  requestId: string;
  userId: string;
}): Promise<ExcuseResult> {
  const row = await prisma.meetingExcuseRequest.findUnique({ where: { id: args.requestId }, select: REQUEST_SELECT });
  if (!row || row.scheduledMeetingId !== args.meetingId) return { kind: "not_found" };
  if (row.userId !== args.userId) return { kind: "forbidden", error: "You can only withdraw your own request." };
  if (row.state !== "Pending") return { kind: "already_decided", state: row.state };
  const claimed = await prisma.meetingExcuseRequest.updateMany({
    where: { id: row.id, state: "Pending" },
    data: { state: "Withdrawn" },
  });
  if (claimed.count === 0) {
    const now = await prisma.meetingExcuseRequest.findUnique({ where: { id: row.id }, select: { state: true } });
    return { kind: "already_decided", state: now?.state ?? "Withdrawn" };
  }
  publishAttendanceChange(row.scheduledMeetingId);
  return { kind: "ok", request: { ...toView(row), state: "Withdrawn" } };
}

export async function decideExcuseRequest(args: {
  meetingId: string;
  requestId: string;
  decision: "approve" | "decline";
  actorId: string;
  actorIsCoreOrAdmin: boolean;
  now?: Date;
}): Promise<ExcuseResult> {
  const now = args.now ?? new Date();
  const row = await prisma.meetingExcuseRequest.findUnique({ where: { id: args.requestId }, select: REQUEST_SELECT });
  if (!row || row.scheduledMeetingId !== args.meetingId) return { kind: "not_found" };
  if (row.state !== "Pending") return { kind: "already_decided", state: row.state };

  const meeting = await prisma.scheduledMeeting.findUnique({ where: { id: args.meetingId }, select: MEETING_SELECT });
  if (!meeting) return { kind: "not_found" };
  if (meeting.organizerId !== args.actorId && !args.actorIsCoreOrAdmin) {
    return { kind: "forbidden", error: "Only the organizer or Core can decide this." };
  }

  const occ = await resolveMeetingOccurrence(meeting, row.occurrenceStart);
  const endsAt = changeWindowEndsAt(occ.end);
  if (now.getTime() >= endsAt.getTime() && !args.actorIsCoreOrAdmin) return { kind: "window_closed", endsAt };

  const key = { scheduledMeetingId: meeting.id, occurrenceStart: row.occurrenceStart, userId: row.userId };
  const current = await prisma.meetingAttendance.findUnique({
    where: { scheduledMeetingId_occurrenceStart_userId: key },
    select: { status: true },
  });
  if (args.decision === "approve" && current?.status === "Here") {
    return { kind: "invalid", error: `${fullName(row.user)} is already marked here.` };
  }

  const state = args.decision === "approve" ? "Approved" : "Declined";
  const claimed = await prisma.meetingExcuseRequest.updateMany({
    where: { id: row.id, state: "Pending" },
    data: { state, decidedByUserId: args.actorId, decidedAt: now },
  });
  if (claimed.count === 0) {
    const latest = await prisma.meetingExcuseRequest.findUnique({ where: { id: row.id }, select: { state: true } });
    return { kind: "already_decided", state: latest?.state ?? "Withdrawn" };
  }

  const started = now.getTime() >= occ.start.getTime();
  const markAbsent = args.decision === "decline" && started && (current?.status ?? null) === null;
  if (args.decision === "approve" || markAbsent) {
    const written = await setAttendanceStatus({
      meetingId: meeting.id,
      occurrenceStart: row.occurrenceStart,
      userId: row.userId,
      status: args.decision === "approve" ? "Excused" : "Absent",
      ...(args.decision === "approve" ? { note: row.reason } : { expectedStatus: null }),
      reason: args.decision === "approve" ? "Can’t make it request approved" : "Can’t make it request declined",
      actorId: args.actorId,
      actorIsCoreOrAdmin: args.actorIsCoreOrAdmin,
      source: "Marker",
      now,
    });
    if (written.kind !== "ok" && written.kind !== "conflict") {
      await prisma.meetingExcuseRequest.updateMany({
        where: { id: row.id, state },
        data: { state: "Pending", decidedByUserId: null, decidedAt: null },
      });
      if (written.kind === "window_closed") return written;
      if (written.kind === "not_found") return written;
      return { kind: "invalid", error: written.error };
    }
  }

  const [tz, actor] = await Promise.all([
    zoneOf(row.userId),
    prisma.user.findUnique({ where: { id: args.actorId }, select: { firstName: true, lastName: true } }),
  ]);
  const when = dayLabel(occ.start, tz);
  await notify({
    eventType: "meeting.excuse_decided",
    createdByUserId: args.actorId,
    message: {
      title:
        args.decision === "approve"
          ? `You’re excused from ${meeting.title} on ${when}`
          : `${fullName(actor)} declined your request for ${meeting.title} on ${when}`,
      body: markAbsent ? "You’re marked absent." : null,
      link: meetingOccurrenceHref(meeting.id, row.occurrenceStart.toISOString()),
    },
    recipients: [{ userId: row.userId }],
  });
  publishAttendanceChange(meeting.id);
  return { kind: "ok", request: { ...toView(row), state } };
}

export async function excuseRequestsFor(args: {
  meetingId: string;
  occurrenceStart: Date;
  viewerId: string;
  canDecide: boolean;
}): Promise<{ mine: ExcuseRequestView | null; pending: ExcuseRequestView[] }> {
  const rows = await prisma.meetingExcuseRequest.findMany({
    where: {
      scheduledMeetingId: args.meetingId,
      occurrenceStart: args.occurrenceStart,
      ...(args.canDecide ? {} : { userId: args.viewerId }),
    },
    orderBy: { createdAt: "desc" },
    select: REQUEST_SELECT,
  });
  const mineRow = rows.find((r) => r.userId === args.viewerId) ?? null;
  return {
    mine: mineRow ? toView(mineRow) : null,
    pending: args.canDecide ? rows.filter((r) => r.state === "Pending").reverse().map(toView) : [],
  };
}

type Db = Pick<Prisma.TransactionClient, "meetingExcuseRequest">;

export async function withdrawRequestsForRemovedGuests(db: Db, meetingId: string, userIds: string[]): Promise<number> {
  if (userIds.length === 0) return 0;
  const res = await db.meetingExcuseRequest.updateMany({
    where: { scheduledMeetingId: meetingId, userId: { in: userIds }, state: "Pending" },
    data: { state: "Withdrawn" },
  });
  return res.count;
}

export async function withdrawRequestsForCancelled(
  db: Db,
  meetingId: string,
  which: { at?: Date; from?: Date } = {},
): Promise<number> {
  const occurrenceStart = which.at ?? (which.from ? { gte: which.from } : undefined);
  const res = await db.meetingExcuseRequest.updateMany({
    where: { scheduledMeetingId: meetingId, state: "Pending", ...(occurrenceStart ? { occurrenceStart } : {}) },
    data: { state: "Withdrawn" },
  });
  return res.count;
}

export function excuseResultResponse(result: ExcuseResult): Response {
  switch (result.kind) {
    case "ok":
      return Response.json({ ok: true, request: result.request });
    case "not_found":
      return Response.json({ error: "Not found" }, { status: 404 });
    case "forbidden":
      return Response.json({ error: result.error }, { status: 403 });
    case "invalid":
      return Response.json({ error: result.error }, { status: 400 });
    case "window_closed":
      return Response.json({ error: "change_window_closed", endsAt: result.endsAt.toISOString() }, { status: 403 });
    case "already_decided":
      return Response.json({ error: "already_decided", state: result.state }, { status: 409 });
  }
}
