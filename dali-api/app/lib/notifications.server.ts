// Shared notification-fetch helpers. The in-app inbox route (`api.notifications.ts`)
// and the MCP `list_my_notifications` tool both call into this module so the
// "what counts as a recent notification" policy lives in one place.

import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { EVENT_TYPES, isEventType, type EventDef } from "~/lib/notification-events";
import { noteForOccurrence } from "~/calendar/lib/meeting-occurrences";
import { resolvedClassNotificationIds } from "~/lib/class-notification-state.server";

// Invites for a Cancelled meeting are hidden everywhere — inbox, bell,
// tasks, and digest emails alike. Combine this with the per-user filter on
// every query.
export const NOT_CANCELLED_MEETING: Prisma.NotificationWhereInput = {
  OR: [
    { scheduledMeetingId: null },
    { scheduledMeeting: { status: { not: "Cancelled" } } },
  ],
};

// "Starting soon" reminders stamp dueAt to the occurrence start. Once that
// time has passed the ping is stale — hide it from live surfaces. Pre-stamp
// reminders with null dueAt fall back to the meeting's selectedAt so
// already-started one-offs clear without a manual dismiss.
const notExpiredMeetingReminder = (now: Date): Prisma.NotificationWhereInput => ({
  OR: [
    { kind: { not: "MeetingReminder" } },
    { dueAt: { gt: now } },
    {
      AND: [
        { dueAt: null },
        {
          OR: [
            { scheduledMeeting: { selectedAt: { gt: now } } },
            { scheduledMeeting: { selectedAt: null } },
          ],
        },
      ],
    },
  ],
});

// An un-RSVP'd invite to a meeting that has already happened is no longer
// something anyone can act on, so it hides itself rather than sitting in the
// feed forever waiting for an answer the meeting no longer needs. Only
// one-offs: a recurring series' selectedAt is its *first* occurrence, and
// future ones are still worth answering. A meeting still in Searching has no
// time yet (selectedAt null) and stays open.
const notPastMeetingInvite = (now: Date): Prisma.NotificationWhereInput => ({
  OR: [
    { kind: { not: "MeetingInvite" } },
    { scheduledMeetingId: null },
    { scheduledMeeting: { recurrenceRule: { not: null } } },
    { scheduledMeeting: { selectedAt: null } },
    { scheduledMeeting: { selectedAt: { gt: now } } },
  ],
});

// A notification linked to an InterviewAssignment is only live while that
// assignment is still Active on a still-Scheduled interview. Once it moves to
// Declined/Replaced or the interview is Cancelled/Completed, the row hides with
// no fan-out writes.
const LIVE_INTERVIEW_ASSIGNMENT: Prisma.NotificationWhereInput = {
  OR: [
    { interviewAssignmentId: null },
    { interviewAssignment: { status: "Active", interview: { status: "Scheduled" } } },
  ],
};

export const STALE_AFTER_EVENTS: [eventType: string, ms: number][] = Object.entries(
  EVENT_TYPES as Record<string, EventDef>,
).flatMap(([eventType, def]) => (def.staleAfterMs ? [[eventType, def.staleAfterMs]] : []));

const notAgedOut = (now: Date): Prisma.NotificationWhereInput => ({
  NOT: {
    OR: STALE_AFTER_EVENTS.map(([eventType, ms]) => ({
      eventType,
      createdAt: { lte: new Date(now.getTime() - ms) },
    })),
  },
});

/**
 * Staleness hides for meeting- and interview-backed notifications that are still
 * awaiting action, as AND clauses. Both read paths build on this — the tasks path
 * (listOpenTasksPage/countOpenTasks, which drive the bell's `taskCount`) and
 * the inbox path (listMyNotifications, which drives the desktop app's feed and
 * dock badge) — so the two counts can't disagree.
 *
 * Only meaningful for unread rows: a row the user has already read is plain
 * history. History (listNotificationHistory) applies these only to its open
 * bucket and annotates the rows via resolveNotificationState instead.
 */
export function liveMeetingPingClauses(now: Date): Prisma.NotificationWhereInput[] {
  return [
    notExpiredMeetingReminder(now),
    notPastMeetingInvite(now),
    LIVE_INTERVIEW_ASSIGNMENT,
    notAgedOut(now),
  ];
}

export interface ListNotificationsOptions {
  /** Hard cap on rows returned. */
  limit?: number;
  /** When true, only return notifications with readAt = null. */
  onlyUnread?: boolean;
  /** Upper bound for `limit`. Defaults to 50. */
  maxLimit?: number;
}

export interface NotificationListResult {
  items: Awaited<ReturnType<typeof prisma.notification.findMany>>;
  unreadCount: number;
}

/**
 * Load the inbox view for a user: a slice of recent notifications plus the
 * total unread count. Default slice mirrors the in-app inbox (last 50,
 * newest first).
 */
export async function listMyNotifications(
  userId: string,
  opts: ListNotificationsOptions = {},
): Promise<NotificationListResult> {
  const limit = Math.max(1, Math.min(opts.limit ?? 50, opts.maxLimit ?? 50));
  const now = new Date();
  const live = liveMeetingPingClauses(now);
  const where: Prisma.NotificationWhereInput = {
    recipientUserId: userId,
    ...(opts.onlyUnread ? { readAt: null } : {}),
    AND: [
      NOT_CANCELLED_MEETING,
      // Staleness only hides rows still awaiting action. A read row stays in
      // the feed as history — the desktop app reads `readAt` off these rows to
      // retire the banners it already delivered.
      { OR: [{ readAt: { not: null } }, { AND: live }] },
    ],
  };

  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    prisma.notification.count({
      where: {
        recipientUserId: userId,
        readAt: null,
        AND: [NOT_CANCELLED_MEETING, ...live],
      },
    }),
  ]);

  const resolved = await resolvedClassNotificationIds(
    userId,
    items.filter((r) => !r.readAt),
  );
  if (resolved.size === 0) return { items, unreadCount };
  return {
    items: items.filter((r) => !resolved.has(r.id)),
    unreadCount: Math.max(0, unreadCount - resolved.size),
  };
}

export type DesktopPrefRow = { eventType: string; desktop: boolean };

/**
 * Desktop-app annotations for feed items: `desktop` — should this item raise a
 * native banner (per-event preference, registry default when no row) — and
 * `urgent` — the registry's timeSensitive flag. Resolved at read time for the
 * same reason preferences aren't stamped on rows: a preference change must
 * apply to rows the app hasn't surfaced yet.
 */
export function annotateDesktopFeed<T extends { eventType: string }>(
  items: T[],
  prefs: DesktopPrefRow[],
): (T & { desktop: boolean; urgent: boolean })[] {
  const desktopByType = new Map(prefs.map((p) => [p.eventType, p.desktop]));
  return items.map((item) => {
    const def: EventDef = isEventType(item.eventType)
      ? EVENT_TYPES[item.eventType]
      : EVENT_TYPES.general;
    return {
      ...item,
      desktop: desktopByType.get(item.eventType) ?? def.defaults.desktop,
      urgent: def.timeSensitive === true,
    };
  });
}

export const FEED_OMITS_MEETING_ID_EVENTS: ReadonlySet<string> = new Set([
  "meeting.check_in_closed",
  "meeting.attendance_wrap_up",
  "meeting.attendance_not_taken",
  "meeting.marked_absent",
  "meeting.excuse_requested",
  "meeting.excuse_decided",
]);

// Installed desktop builds show RSVP buttons on any item carrying a meeting id.
export function omitMeetingIdForFeed<T extends { eventType: string; scheduledMeetingId: string | null }>(
  items: T[],
): T[] {
  return items.map((item) =>
    FEED_OMITS_MEETING_ID_EVENTS.has(item.eventType) ? { ...item, scheduledMeetingId: null } : item,
  );
}

export type RecordPromptFeedFields = {
  recordPrompt: {
    scheduledMeetingId: string;
    occurrenceStart: string;
    notePageId: string | null;
    hasVideoLink: boolean;
  } | null;
};

/**
 * Desktop-app annotation for the "Record this meeting?" notification: the
 * occurrence's note tab (if one exists yet, for the `?record=1` deep link)
 * and whether the meeting has a video link, so the native banner can decide
 * what to show without a follow-up fetch. Every other item gets
 * `recordPrompt: null`.
 */
export async function annotateRecordPromptFeed<
  T extends { eventType: string; scheduledMeetingId: string | null; occurrenceStart: Date | null },
>(items: T[]): Promise<(T & RecordPromptFeedFields)[]> {
  const targets = items.filter(
    (i) => i.eventType === "meeting.record_prompt" && i.scheduledMeetingId && i.occurrenceStart,
  );
  const meetingIds = Array.from(new Set(targets.map((i) => i.scheduledMeetingId!)));
  const meetings = meetingIds.length
    ? await prisma.scheduledMeeting.findMany({
        where: { id: { in: meetingIds } },
        select: {
          id: true,
          meetingUrl: true,
          notePages: { select: { id: true, meetingOccurrenceStart: true } },
        },
      })
    : [];
  const byId = new Map(meetings.map((m) => [m.id, m]));

  return items.map((item) => {
    if (item.eventType !== "meeting.record_prompt" || !item.scheduledMeetingId || !item.occurrenceStart) {
      return { ...item, recordPrompt: null };
    }
    const meeting = byId.get(item.scheduledMeetingId);
    if (!meeting) return { ...item, recordPrompt: null };
    return {
      ...item,
      recordPrompt: {
        scheduledMeetingId: item.scheduledMeetingId,
        occurrenceStart: item.occurrenceStart.toISOString(),
        notePageId: noteForOccurrence(meeting.notePages, item.occurrenceStart)?.id ?? null,
        hasVideoLink: meeting.meetingUrl != null,
      },
    };
  });
}

// How far back to look for banners worth retiring. A delivered native banner
// can sit in Notification Center indefinitely, but a month past the meeting is
// well beyond the point where retiring one matters, and the window keeps the
// query bounded.
const RETIRED_LOOKBACK_MS = 30 * 24 * 3_600_000;
const RETIRED_CAP = 200;

/**
 * Ids of meeting-backed rows that the live-surface hides have dropped while
 * still unread: a "Starting soon" reminder whose occurrence has passed, an
 * un-RSVP'd one-off invite to a meeting that already happened, anything on a
 * Cancelled meeting, an assignment to an interview the member is no longer on.
 *
 * The desktop app retires a delivered banner when its row comes back through
 * the feed with `readAt` set — which never happens to these, because going
 * stale removes them from the feed instead of marking them read. So the banner
 * outlives the meeting (a "Starting soon" ping still sitting in Notification
 * Center a day later). The feed payload carries these ids so the shell can
 * clear them; resolving the list server-side is what makes it survive an app
 * restart, which in-memory client tracking would not.
 */
export async function listRetiredMeetingPingIds(
  userId: string,
  now = new Date(),
): Promise<string[]> {
  const candidates = await prisma.notification.findMany({
    where: {
      recipientUserId: userId,
      readAt: null,
      OR: [
        { scheduledMeetingId: { not: null } },
        { interviewAssignmentId: { not: null } },
        { eventType: { in: STALE_AFTER_EVENTS.map(([eventType]) => eventType) } },
      ],
      createdAt: { gte: new Date(now.getTime() - RETIRED_LOOKBACK_MS) },
    },
    orderBy: { createdAt: "desc" },
    take: RETIRED_CAP,
    select: { id: true },
  });
  if (candidates.length === 0) return [];

  // Re-ask for the same rows through the live-surface clauses: what they drop
  // is exactly what the feed hid, so the difference is the set to retire.
  // Asking twice beats negating the clauses — one definition of "live", and no
  // NOT over relation filters and nullable dueAt comparisons.
  const ids = candidates.map((r) => r.id);
  const live = await prisma.notification.findMany({
    where: {
      id: { in: ids },
      AND: [NOT_CANCELLED_MEETING, ...liveMeetingPingClauses(now)],
    },
    select: { id: true },
  });
  const liveIds = new Set(live.map((r) => r.id));
  return ids.filter((id) => !liveIds.has(id));
}
