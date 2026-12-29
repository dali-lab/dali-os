import { prisma } from "~/lib/db.server";
import { getPageAccessBulk, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { expandOccurrences, type Occurrence } from "~/calendar/lib/meeting-occurrences";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { pageOpenHref } from "~/drive/lib/page-href";
import type { Prisma } from "~/generated/prisma/client";

export const UPCOMING_LIMIT = 3;
export const UPCOMING_WINDOW_DAYS = 7;
// An exception can move an occurrence across the window edge, so scan wider than what is kept.
const GUARD_MS = 24 * 60 * 60_000;

/** A meeting the viewer is in, opening onto its notes. */
export type UpcomingMeeting = {
  meetingId: string;
  title: string;
  /** ISO start of the series' running or next occurrence. */
  startsAt: string;
  endsAt: string;
  href: string;
};

const NOTEBOOK_SELECT = { ...PAGE_ACCESS_SELECT, kind: true } as const;

type NotebookRow = Prisma.PageGetPayload<{ select: typeof NOTEBOOK_SELECT }>;

export async function loadUpcomingMeetings(viewerId: string, request?: Request): Promise<UpcomingMeeting[]> {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + UPCOMING_WINDOW_DAYS * 24 * 60 * 60_000);
  const series = soonestPerSeries(await upcomingMeetings(viewerId, now, windowEnd), now, windowEnd).flatMap(
    ({ meeting, next }) => (meeting.notebook ? [{ meetingId: meeting.id, title: meeting.title, next, notebook: meeting.notebook }] : []),
  );

  const notebooks = new Map<string, NotebookRow>();
  for (const { notebook } of series) notebooks.set(notebook.id, notebook);
  const access = await getPageAccessBulk(viewerId, [...notebooks.values()], request);

  return series
    .filter(({ notebook }) => access.get(notebook.id)?.canView === true)
    .slice(0, UPCOMING_LIMIT)
    .map(({ meetingId, title, next, notebook }) => ({
      meetingId,
      title,
      startsAt: next.start.toISOString(),
      endsAt: next.end.toISOString(),
      href: pageOpenHref(notebook.kind, notebook.id),
    }));
}

function upcomingMeetings(viewerId: string, now: Date, windowEnd: Date) {
  return prisma.scheduledMeeting.findMany({
    where: {
      notebookId: { not: null },
      status: "Confirmed",
      selectedAt: { not: null, lte: windowEnd },
      OR: [{ recurrenceRule: { not: null } }, { selectedAt: { gte: new Date(now.getTime() - GUARD_MS) } }],
      AND: [{ OR: [{ organizerId: viewerId }, { participantUserIds: { has: viewerId } }] }],
    },
    select: {
      id: true,
      title: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
      notebook: { select: NOTEBOOK_SELECT },
    },
  });
}

type Series = Parameters<typeof expandOccurrences>[0] & { exceptions: Parameters<typeof expandOccurrences>[1] };

/** One entry per meeting series: its earliest occurrence still running or starting by windowEnd, soonest first. */
function soonestPerSeries<T extends Series>(meetings: T[], now: Date, windowEnd: Date): { meeting: T; next: Occurrence }[] {
  const scanFrom = new Date(now.getTime() - GUARD_MS);
  const scanTo = new Date(windowEnd.getTime() + GUARD_MS);
  const rows: { meeting: T; next: Occurrence }[] = [];
  for (const meeting of meetings) {
    let next: Occurrence | null = null;
    for (const occ of expandOccurrences(meeting, meeting.exceptions, scanFrom, scanTo)) {
      if (occ.end <= now || occ.start > windowEnd) continue;
      if (!next || occ.start < next.start) next = occ;
    }
    if (next) rows.push({ meeting, next });
  }
  return rows.sort((a, b) => a.next.start.getTime() - b.next.start.getTime());
}

export const PROJECT_MEETING_LIMIT = 5;
const PROJECT_WINDOW_DAYS = 28;

export type ProjectMeeting = {
  key: string;
  title: string;
  isPartner: boolean;
  startsAt: string;
  endsAt: string;
  /** Runs on this weekday every week, and this occurrence hasn't been moved. */
  weekly: boolean;
  place: string | null;
  href: string | null;
  joinUrl: string | null;
  notesHref: string | null;
};

const SHARED_TITLES: Partial<Record<string, string>> = { Team: "Team meeting", Partner: "Partner meeting" };
const VIDEO_PLACES: Partial<Record<string, string>> = { GoogleMeet: "Google Meet", Zoom: "Zoom" };
const WEB_ADDRESS = /https?:\/\/|www\./i;

function runsWeekly(rule: string | null): boolean {
  if (!rule || !/FREQ=WEEKLY/i.test(rule)) return false;
  if (Number(/INTERVAL=(\d+)/i.exec(rule)?.[1] ?? 1) > 1) return false;
  return !/BYDAY=[^;\s]*,/i.test(rule);
}

/**
 * The next time each of a project's meetings runs. The team and the people invited get the meeting
 * itself. Everyone else gets only when the regular team and partner meetings are.
 */
export async function loadProjectMeetings({
  projectId,
  viewer,
  request,
  now = new Date(),
}: {
  projectId: string;
  viewer: { userId: string; onTeam: boolean };
  request?: Request;
  now?: Date;
}): Promise<ProjectMeeting[]> {
  const windowEnd = new Date(now.getTime() + PROJECT_WINDOW_DAYS * 24 * 60 * 60_000);
  const meetings = await prisma.scheduledMeeting.findMany({
    where: {
      projectId,
      status: { not: "Cancelled" },
      selectedAt: { not: null, lte: new Date(windowEnd.getTime() + GUARD_MS) },
      OR: [
        { recurrenceRule: { not: null } },
        { selectedAt: { gte: new Date(now.getTime() - GUARD_MS) } },
      ],
    },
    select: {
      id: true,
      title: true,
      meetingType: true,
      organizerId: true,
      participantUserIds: true,
      location: true,
      meetingUrl: true,
      videoProvider: true,
      rooms: { select: { name: true } },
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
    },
  });
  type Row = (typeof meetings)[number];
  const canOpen = (m: Row) =>
    viewer.onTeam || m.organizerId === viewer.userId || m.participantUserIds.includes(viewer.userId);
  const sharedTitle = (m: Row) => (m.recurrenceRule && m.meetingType ? SHARED_TITLES[m.meetingType] : undefined);

  const shown = soonestPerSeries(
    meetings.filter((m) => canOpen(m) || sharedTitle(m)),
    now,
    windowEnd,
  ).slice(0, PROJECT_MEETING_LIMIT);

  const opened = shown.filter(({ meeting }) => canOpen(meeting));
  const notes = opened.length
    ? await prisma.page.findMany({
        where: {
          archivedAt: null,
          OR: opened.map(({ meeting, next }) => ({
            meetingNoteId: meeting.id,
            meetingOccurrenceStart: next.originalStart,
          })),
        },
        select: { ...NOTEBOOK_SELECT, meetingNoteId: true },
      })
    : [];
  const access = await getPageAccessBulk(viewer.userId, notes, request);
  const noteOf = new Map(notes.filter((n) => access.get(n.id)?.canView).map((n) => [n.meetingNoteId, n]));

  return shown.map(({ meeting, next }, i) => {
    const open = canOpen(meeting);
    const note = open ? noteOf.get(meeting.id) : undefined;
    const typed = meeting.location?.trim();
    const place =
      meeting.rooms.map((r) => r.name).join(", ") ||
      (typed && !WEB_ADDRESS.test(typed) ? typed : null) ||
      (meeting.videoProvider ? (VIDEO_PLACES[meeting.videoProvider] ?? null) : null);
    return {
      key: open ? meeting.id : `regular-${i}`,
      title: open ? meeting.title : sharedTitle(meeting)!,
      isPartner: meeting.meetingType === "Partner",
      startsAt: next.start.toISOString(),
      endsAt: next.end.toISOString(),
      weekly: runsWeekly(meeting.recurrenceRule) && next.start.getTime() === next.originalStart.getTime(),
      place: open ? place : null,
      href: !open
        ? null
        : meeting.recurrenceRule
          ? meetingOccurrenceHref(meeting.id, next.originalStart.toISOString())
          : `/calendar/meeting/${meeting.id}`,
      joinUrl: open && meeting.meetingUrl && /^https?:\/\//i.test(meeting.meetingUrl) ? meeting.meetingUrl : null,
      notesHref: note ? pageOpenHref(note.kind, note.id) : null,
    };
  });
}
