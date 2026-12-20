import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import type { AttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { canChange, changeWindowEndsAt, visibleTime } from "~/calendar/lib/attendance-summary";
import type { AttendanceSource, AttendanceStatus } from "~/calendar/lib/attendance-summary";
import type { Occurrence } from "~/calendar/lib/meeting-occurrences";
import type { AttendancePanelData, PanelChange, PanelRow } from "~/components/meeting/attendance/types";

type NameUser = { firstName: string | null; lastName: string | null; daliEmail: string | null };

const nameOf = (u: NameUser | null | undefined, fallback: string) => (u ? fullName(u) || u.daliEmail || fallback : fallback);

export async function loadAttendancePanel({
  meeting,
  occurrence,
  viewerId,
  caps,
  now = new Date(),
}: {
  meeting: {
    id: string;
    title: string;
    attendanceMode: string;
    optionalUserIds?: string[] | null;
  };
  occurrence: Occurrence;
  viewerId: string;
  caps: AttendanceCaps;
  now?: Date;
}): Promise<AttendancePanelData> {
  const key = { scheduledMeetingId: meeting.id, occurrenceStart: occurrence.originalStart };
  const [rows, changes, requests, ownRequest] = await Promise.all([
    prisma.meetingAttendance.findMany({
      where: key,
      select: {
        userId: true,
        status: true,
        late: true,
        absenceNote: true,
        source: true,
        markedByUserId: true,
        markedAt: true,
        checkedInAt: true,
        arrivedAt: true,
        user: { select: { firstName: true, lastName: true, daliEmail: true, photoUrl: true } },
      },
    }),
    prisma.meetingAttendanceChange.findMany({
      where: key,
      orderBy: { at: "desc" },
      select: {
        userId: true,
        fromStatus: true,
        toStatus: true,
        fromLate: true,
        toLate: true,
        actorUserId: true,
        reason: true,
        source: true,
        at: true,
      },
    }),
    prisma.meetingExcuseRequest.findMany({
      where: { ...key, state: "Pending" },
      orderBy: { createdAt: "asc" },
      select: { id: true, userId: true, reason: true, user: { select: { firstName: true, lastName: true, daliEmail: true } } },
    }),
    prisma.meetingExcuseRequest.findFirst({
      where: { ...key, userId: viewerId, state: { not: "Withdrawn" } },
      orderBy: { createdAt: "desc" },
      select: { id: true, reason: true, state: true },
    }),
  ]);

  const names: Record<string, string> = {};
  for (const r of rows) names[r.userId] = nameOf(r.user, r.userId);
  const otherIds = new Set<string>();
  if (!names[viewerId]) otherIds.add(viewerId);
  for (const r of rows) if (r.markedByUserId && !names[r.markedByUserId]) otherIds.add(r.markedByUserId);
  for (const c of changes) if (c.actorUserId && !names[c.actorUserId]) otherIds.add(c.actorUserId);
  if (otherIds.size > 0) {
    const others = await prisma.user.findMany({
      where: { id: { in: [...otherIds] } },
      select: { id: true, firstName: true, lastName: true, daliEmail: true },
    });
    for (const u of others) names[u.id] = nameOf(u, u.id);
  }

  const historyByUser = new Map<string, typeof changes>();
  for (const c of changes) {
    const list = historyByUser.get(c.userId) ?? [];
    if (list.length < 2) list.push(c);
    historyByUser.set(c.userId, list);
  }

  const optional = new Set(meeting.optionalUserIds ?? []);
  const end = occurrence.end;
  const panelRows: PanelRow[] = await Promise.all(rows.map(async (r) => {
    const time = (t: Date | null) =>
      visibleTime({ viewerId, rowUserId: r.userId, canSeeTimes: caps.canSeeTimes, time: t })?.toISOString() ?? null;
    const toChange = (c: (typeof changes)[number] | undefined): PanelChange | null =>
      c
        ? {
            fromStatus: c.fromStatus as AttendanceStatus | null,
            toStatus: c.toStatus as AttendanceStatus | null,
            fromLate: c.fromLate,
            toLate: c.toLate,
            actorName: c.actorUserId ? (names[c.actorUserId] ?? null) : null,
            reason: c.reason,
            source: c.source as AttendanceSource,
            at: time(c.at),
          }
        : null;
    const [last, prev] = historyByUser.get(r.userId) ?? [];
    const source = r.source as AttendanceSource | null;
    return {
      userId: r.userId,
      name: names[r.userId]!,
      photoUrl: await resolvePhotoUrl(r.user.photoUrl),
      optional: optional.has(r.userId),
      status: r.status as AttendanceStatus | null,
      late: r.late,
      reason: r.absenceNote,
      source,
      markedByUserId: r.markedByUserId,
      markedByName: r.markedByUserId ? (names[r.markedByUserId] ?? null) : null,
      markedAfterMeeting:
        r.status !== null &&
        (source === "Marker" || source === "Scan") &&
        r.markedAt !== null &&
        r.markedAt.getTime() > end.getTime(),
      checkedInAt: time(r.checkedInAt),
      arrivedAt: time(r.arrivedAt),
      markedAt: time(r.markedAt),
      lastChange: toChange(last),
      before: toChange(prev),
    };
  }));

  return {
    meetingId: meeting.id,
    meetingTitle: meeting.title,
    occurrenceStart: occurrence.originalStart.toISOString(),
    startIso: occurrence.start.toISOString(),
    endIso: end.toISOString(),
    viewerId,
    selfCheckIn: meeting.attendanceMode === "SelfCheckIn",
    canMark: caps.canMark,
    canSeeTimes: caps.canSeeTimes,
    isCoreOrAdmin: caps.isCoreOrAdmin,
    isOrganizer: caps.isOrganizer,
    canChangeNow: canChange({ canMark: caps.canMark, isCoreOrAdmin: caps.isCoreOrAdmin, occurrenceEnd: end, now }),
    changeWindowEndsAt: changeWindowEndsAt(end).toISOString(),
    rows: panelRows,
    optionalUserIds: [...optional],
    pendingRequests: requests.map((q) => ({
      id: q.id,
      userId: q.userId,
      name: nameOf(q.user, q.userId),
      reason: q.reason,
    })),
    ownRequest: ownRequest ?? null,
    names,
  };
}
