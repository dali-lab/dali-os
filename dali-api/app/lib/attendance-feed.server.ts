import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { currentTerm } from "~/lib/roles";
import { decodeCursor, keysetPage } from "~/lib/pagination";
import { CHECK_IN_GRACE_MIN, ownsGoogleEvent } from "~/calendar/lib/meeting-occurrences";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import {
  canChange,
  changeWindowEndsAt,
  summarize,
  visibleTime,
  type AttendanceSource,
  type AttendanceStatus,
  type AttendanceSummary,
} from "~/calendar/lib/attendance-summary";
import type { PanelChange, PanelRequest, PanelRow } from "~/components/meeting/attendance/types";

export const OLDER_PAGE_SIZE = 30;
const CURRENT_WINDOW_MS = 24 * 60 * 60_000;
export const NOT_TAKEN_AFTER_MS = 48 * 60 * 60_000;

export type AttendanceCardAttendee = PanelRow & { present: boolean };

export interface AttendanceCard {
  id: string;
  meetingId: string;
  occurrenceStart: string;
  title: string;
  typeLabel: string;
  scope: string;
  startsAt: string | null;
  endsAt: string | null;
  started: boolean;
  isPast: boolean;
  viewerId: string;
  organizerName: string;
  selfCheckIn: boolean;
  checkInOpensAt: string | null;
  invited: number;
  checkedIn: number;
  summary: AttendanceSummary;
  optionalCount: number;
  attendanceNotTaken: boolean;
  viewerPresent: boolean;
  viewerStatus: AttendanceStatus | null;
  canManage: boolean;
  canSeeTimes: boolean;
  canChange: boolean;
  changesClosedAt: string | null;
  changesClosed: boolean;
  canEdit: boolean;
  tracked: boolean;
  savesToGoogle: boolean;
  recurring: boolean;
  attendees: AttendanceCardAttendee[];
  /** Undecided "Can't make it" requests, shown to everyone invited like statuses. */
  pendingRequests: PanelRequest[];
}

interface Viewer {
  userId: string;
  core: boolean;
}

type OccurrenceKey = { scheduledMeetingId: string; occurrenceStart: Date };

function meetingWhere(userId: string, q: string) {
  const contains = { contains: q, mode: "insensitive" as const };
  const person = [{ firstName: contains }, { lastName: contains }, { daliEmail: contains }];
  return {
    status: { not: "Cancelled" as const },
    AND: [
      { OR: [{ organizerId: userId }, { participantUserIds: { has: userId } }] },
      { attendance: { some: {} } },
      ...(q
        ? [
            {
              OR: [
                { title: contains },
                { meetingTypeLabel: contains },
                { project: { name: contains } },
                { organizer: { OR: person } },
                { attendance: { some: { user: { OR: person } } } },
              ],
            },
          ]
        : []),
    ],
  };
}

type ChangeRow = {
  scheduledMeetingId: string;
  occurrenceStart: Date;
  userId: string;
  fromStatus: AttendanceStatus | null;
  toStatus: AttendanceStatus | null;
  fromLate: boolean;
  toLate: boolean;
  reason: string | null;
  actorUserId: string | null;
  source: AttendanceSource;
  at: Date;
};

const historyKey = (meetingId: string, occurrenceStart: Date, userId: string) =>
  `${meetingId}:${occurrenceStart.getTime()}:${userId}`;

async function loadHistory(keys: OccurrenceKey[]): Promise<Map<string, ChangeRow[]>> {
  const out = new Map<string, ChangeRow[]>();
  if (keys.length === 0) return out;
  const rows = (await prisma.meetingAttendanceChange.findMany({
    where: { OR: keys.map((k) => ({ scheduledMeetingId: k.scheduledMeetingId, occurrenceStart: k.occurrenceStart })) },
    orderBy: { at: "asc" },
    select: {
      scheduledMeetingId: true,
      occurrenceStart: true,
      userId: true,
      fromStatus: true,
      toStatus: true,
      fromLate: true,
      toLate: true,
      reason: true,
      actorUserId: true,
      source: true,
      at: true,
    },
  })) as ChangeRow[];
  for (const row of rows) {
    const key = historyKey(row.scheduledMeetingId, row.occurrenceStart, row.userId);
    out.set(key, [...(out.get(key) ?? []), row]);
  }
  return out;
}

async function loadNames(ids: Iterable<string>): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, firstName: true, lastName: true, daliEmail: true },
  });
  return new Map(users.map((u) => [u.id, fullName(u) || u.daliEmail || "Someone"]));
}

async function buildCards(
  meetingIds: string[],
  attendanceWhere: object,
  viewer: Viewer,
): Promise<AttendanceCard[]> {
  if (meetingIds.length === 0) return [];
  const { userId, core } = viewer;
  const [meetings, assignments, term] = await Promise.all([
    prisma.scheduledMeeting.findMany({
      where: { id: { in: meetingIds } },
      select: {
        id: true,
        title: true,
        selectedAt: true,
        durationMinutes: true,
        recurrenceRule: true,
        meetingType: true,
        meetingTypeLabel: true,
        isCoreMeeting: true,
        organizerId: true,
        externalEventId: true,
        googleEventOrigin: true,
        attendanceMode: true,
        optionalUserIds: true,
        project: { select: { id: true, name: true } },
        organizer: { select: { firstName: true, lastName: true, daliEmail: true } },
        exceptions: {
          select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
        },
        attendance: {
          where: attendanceWhere,
          orderBy: { user: { lastName: "asc" } },
          select: {
            occurrenceStart: true,
            status: true,
            present: true,
            late: true,
            arrivedAt: true,
            checkedInAt: true,
            markedAt: true,
            markedByUserId: true,
            source: true,
            absenceNote: true,
            userId: true,
            user: { select: { id: true, firstName: true, lastName: true, daliEmail: true } },
          },
        },
      },
    }),
    prisma.projectAssignment.findMany({
      where: { userId },
      select: { projectId: true, level: true, termId: true },
    }),
    currentTerm(),
  ]);
  const memberProjectIds = new Set(assignments.map((a) => a.projectId));
  const mentorProjectIds = new Set(
    assignments.filter((a) => a.level === "P3" && term && a.termId === term.id).map((a) => a.projectId),
  );

  const keys = meetings.flatMap((m) => {
    const seen = new Map<number, Date>();
    for (const a of m.attendance) seen.set(a.occurrenceStart.getTime(), a.occurrenceStart);
    return [...seen.values()].map((occurrenceStart) => ({ scheduledMeetingId: m.id, occurrenceStart }));
  });
  const [savesToGoogleEntries, history, pending] = await Promise.all([
    Promise.all(
      meetings.map(async (m): Promise<[string, boolean]> => [
        m.id,
        (m.organizerId === userId || core) && !ownsGoogleEvent(m) && (await trackedEditAccess(m.id, userId)).editable,
      ]),
    ),
    loadHistory(keys),
    keys.length
      ? prisma.meetingExcuseRequest.findMany({
          where: { state: "Pending", OR: keys },
          orderBy: { createdAt: "asc" },
          select: { id: true, userId: true, reason: true, scheduledMeetingId: true, occurrenceStart: true },
        })
      : [],
  ]);
  const savesToGoogle = new Map(savesToGoogleEntries);
  const names = await loadNames([
    ...meetings.flatMap((m) => m.attendance.flatMap((a) => (a.markedByUserId ? [a.markedByUserId] : []))),
    ...[...history.values()].flatMap((rows) => rows.flatMap((r) => (r.actorUserId ? [r.actorUserId] : []))),
    ...pending.map((q) => q.userId),
  ]);

  const now = new Date();
  return meetings.flatMap((m) => {
    const isOrganizer = m.organizerId === userId;
    const canManage = isOrganizer || core || (m.project !== null && memberProjectIds.has(m.project.id));
    const canSeeTimes = isOrganizer || core || (m.project !== null && mentorProjectIds.has(m.project.id));
    const canEdit = isOrganizer || core;
    const selfCheckIn = m.attendanceMode === "SelfCheckIn";
    const optional = new Set(m.optionalUserIds);
    const scope = m.project ? m.project.name : m.isCoreMeeting ? "Core" : "General";
    const typeLabel =
      m.meetingType === "Other" ? m.meetingTypeLabel || "Meeting" : (m.meetingType ?? "Meeting");
    const byOccurrence = new Map<number, typeof m.attendance>();
    for (const a of m.attendance) {
      const key = a.occurrenceStart.getTime();
      byOccurrence.set(key, [...(byOccurrence.get(key) ?? []), a]);
    }
    const exceptions = new Map(m.exceptions.map((e) => [e.originalStart.getTime(), e]));
    return [...byOccurrence].flatMap(([key, rows]): AttendanceCard[] => {
      const exception = exceptions.get(key);
      if (exception?.cancelled) return [];
      const start = m.selectedAt ? (exception?.overrideStart ?? new Date(key)) : null;
      const durationMin = exception?.overrideDurationMin ?? m.durationMinutes;
      const end = start ? new Date(start.getTime() + durationMin * 60_000) : null;
      const isPast = end !== null && end.getTime() < now.getTime();
      const time = (rowUserId: string, at: Date | null) =>
        visibleTime({ viewerId: userId, rowUserId, canSeeTimes, time: at })?.toISOString() ?? null;
      const describe = (r: ChangeRow): PanelChange => ({
        fromStatus: r.fromStatus,
        toStatus: r.toStatus,
        fromLate: r.fromLate,
        toLate: r.toLate,
        source: r.source,
        actorName: r.actorUserId ? (names.get(r.actorUserId) ?? null) : null,
        at: time(r.userId, r.at),
        reason: r.reason,
      });

      const attendees = rows.map((a): AttendanceCardAttendee => {
        const changes = history.get(historyKey(m.id, a.occurrenceStart, a.userId)) ?? [];
        let lastIdx = changes.length - 1;
        while (lastIdx >= 0 && changes[lastIdx]!.fromStatus === null) lastIdx -= 1;
        const status = a.status as AttendanceStatus | null;
        return {
          userId: a.user.id,
          name: fullName(a.user) || a.user.daliEmail || a.user.id,
          photoUrl: null,
          status,
          present: status === "Here",
          late: status === "Here" && a.late,
          optional: optional.has(a.userId),
          reason: a.absenceNote,
          source: (a.source as AttendanceSource | null) ?? null,
          markedByUserId: a.markedByUserId,
          markedByName: a.markedByUserId ? (names.get(a.markedByUserId) ?? null) : null,
          markedAfterMeeting:
            status !== null &&
            (a.source === "Marker" || a.source === "Scan") &&
            end !== null &&
            a.markedAt !== null &&
            a.markedAt.getTime() > end.getTime(),
          checkedInAt: status === "Here" ? time(a.userId, a.checkedInAt) : null,
          arrivedAt: status === "Here" && a.late ? time(a.userId, a.arrivedAt) : null,
          markedAt: time(a.userId, a.markedAt),
          lastChange: lastIdx >= 0 ? describe(changes[lastIdx]!) : null,
          before: lastIdx > 0 ? describe(changes[lastIdx - 1]!) : null,
        };
      });

      const summary = summarize({
        rows: attendees,
        invitedUserIds: attendees.map((a) => a.userId),
        optionalUserIds: m.optionalUserIds,
      });
      const windowEnd = end ? changeWindowEndsAt(end) : null;
      const changesClosed = windowEnd !== null && now.getTime() >= windowEnd.getTime();
      const checkInOpensAt = selfCheckIn && start ? start.getTime() - CHECK_IN_GRACE_MIN * 60_000 : null;
      const viewerRow = attendees.find((a) => a.userId === userId);
      const pendingRequests = pending
        .filter((q) => q.scheduledMeetingId === m.id && q.occurrenceStart.getTime() === key)
        .map((q) => ({
          id: q.id,
          userId: q.userId,
          name: attendees.find((a) => a.userId === q.userId)?.name ?? names.get(q.userId) ?? "Someone",
          reason: q.reason,
        }));
      return [
        {
          id: `${m.id}:${key}`,
          meetingId: m.id,
          occurrenceStart: new Date(key).toISOString(),
          title: m.title,
          typeLabel,
          scope,
          startsAt: start?.toISOString() ?? null,
          endsAt: end?.toISOString() ?? null,
          started: start !== null && start.getTime() <= now.getTime(),
          isPast,
          viewerId: userId,
          organizerName: fullName(m.organizer) || m.organizer.daliEmail || "Unknown",
          selfCheckIn,
          checkInOpensAt: checkInOpensAt && checkInOpensAt > now.getTime() ? new Date(checkInOpensAt).toISOString() : null,
          invited: attendees.length,
          checkedIn: summary.here,
          summary,
          optionalCount: attendees.filter((a) => a.optional).length,
          attendanceNotTaken:
            !selfCheckIn &&
            end !== null &&
            now.getTime() > end.getTime() + NOT_TAKEN_AFTER_MS &&
            summary.notMarked > 0,
          viewerPresent: viewerRow?.present ?? false,
          viewerStatus: viewerRow?.status ?? null,
          canManage,
          canSeeTimes,
          canChange:
            isPast && end !== null && canChange({ canMark: canManage, isCoreOrAdmin: core, occurrenceEnd: end, now }),
          changesClosedAt: windowEnd?.toISOString() ?? null,
          changesClosed,
          canEdit,
          tracked: !ownsGoogleEvent(m),
          savesToGoogle: savesToGoogle.get(m.id) ?? false,
          recurring: m.recurrenceRule !== null,
          attendees,
          pendingRequests,
        },
      ];
    });
  });
}

// Occurrences that stay in the first response: recent or upcoming ones,
// unscheduled meetings, and rescheduled occurrences whose new time is recent.
function splitWhere(ids: string[], cutoff: Date, rescheduled: OccurrenceKey[]) {
  const base = { scheduledMeetingId: { in: ids } };
  const rescheduledKeys = rescheduled.map((k) => ({
    scheduledMeetingId: k.scheduledMeetingId,
    occurrenceStart: k.occurrenceStart,
  }));
  return {
    current: {
      ...base,
      OR: [
        { occurrenceStart: { gte: cutoff } },
        { meeting: { selectedAt: null } },
        ...rescheduledKeys,
      ],
    },
    older: {
      ...base,
      occurrenceStart: { lt: cutoff },
      meeting: { selectedAt: { not: null } },
      ...(rescheduledKeys.length ? { NOT: { OR: rescheduledKeys } } : {}),
    },
  };
}
async function olderPage(
  where: object,
  cursorRaw: string | null,
  viewer: Viewer,
): Promise<{ items: AttendanceCard[]; nextCursor: string | null }> {
  const cursor = decodeCursor(cursorRaw);
  const after = cursor
    ? (() => {
        const at = new Date(cursor.at);
        return {
          OR: [
            { occurrenceStart: { lt: at } },
            { occurrenceStart: at, scheduledMeetingId: { lt: cursor.id } },
          ],
        };
      })()
    : {};
  const keys = await prisma.meetingAttendance.groupBy({
    by: ["scheduledMeetingId", "occurrenceStart"],
    where: { AND: [where, after] },
    orderBy: [{ occurrenceStart: "desc" }, { scheduledMeetingId: "desc" }],
    take: OLDER_PAGE_SIZE + 1,
  });
  const page = keysetPage(keys, OLDER_PAGE_SIZE, (k) => ({
    at: k.occurrenceStart.toISOString(),
    id: k.scheduledMeetingId,
  }));
  const pairs = page.items.map((k) => ({
    scheduledMeetingId: k.scheduledMeetingId,
    occurrenceStart: k.occurrenceStart,
  }));
  const items = await buildCards(
    [...new Set(pairs.map((p) => p.scheduledMeetingId))],
    { OR: pairs },
    viewer,
  );
  const wanted = new Set(pairs.map((p) => `${p.scheduledMeetingId}:${p.occurrenceStart.getTime()}`));
  return {
    items: items
      .filter((c) => wanted.has(c.id))
      .sort(
        (a, b) =>
          b.occurrenceStart.localeCompare(a.occurrenceStart) || b.meetingId.localeCompare(a.meetingId),
      ),
    nextCursor: page.nextCursor,
  };
}

export async function loadAttendanceFeed(
  viewer: Viewer,
  opts: { q?: string; cursor?: string | null },
): Promise<{ items: AttendanceCard[]; nextCursor: string | null }> {
  const q = (opts.q ?? "").trim();
  const visible = await prisma.scheduledMeeting.findMany({
    where: meetingWhere(viewer.userId, q),
    select: { id: true },
  });
  const ids = visible.map((m) => m.id);
  if (ids.length === 0) return { items: [], nextCursor: null };

  const cutoff = new Date(Date.now() - CURRENT_WINDOW_MS);
  const rescheduled = await prisma.meetingException.findMany({
    where: { scheduledMeetingId: { in: ids }, overrideStart: { gte: cutoff } },
    select: { scheduledMeetingId: true, originalStart: true },
  });
  const where = splitWhere(
    ids,
    cutoff,
    rescheduled.map((e) => ({
      scheduledMeetingId: e.scheduledMeetingId,
      occurrenceStart: e.originalStart,
    })),
  );

  if (typeof opts.cursor === "string") return olderPage(where.older, opts.cursor, viewer);

  const currentMeetings = await prisma.meetingAttendance.groupBy({
    by: ["scheduledMeetingId"],
    where: where.current,
  });
  const [current, older] = await Promise.all([
    buildCards(currentMeetings.map((m) => m.scheduledMeetingId), where.current, viewer),
    olderPage(where.older, null, viewer),
  ]);
  return { items: [...current, ...older.items], nextCursor: older.nextCursor };
}

export async function loadAttendanceCard(
  viewer: Viewer,
  meetingId: string,
  occurrenceStart: Date,
): Promise<AttendanceCard | null> {
  const visible = await prisma.scheduledMeeting.findFirst({
    where: { id: meetingId, ...meetingWhere(viewer.userId, "") },
    select: { id: true },
  });
  if (!visible) return null;
  const cards = await buildCards([meetingId], { scheduledMeetingId: meetingId, occurrenceStart }, viewer);
  return cards[0] ?? null;
}
