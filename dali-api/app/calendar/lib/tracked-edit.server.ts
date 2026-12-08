import { prisma } from "~/lib/db.server";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { fullName } from "~/lib/display";
import { generalCalendarId, generalCalendarName, isGeneralCalendarEvent } from "~/calendar/lib/general-calendar";
import { trackedEditBlockedMessage } from "~/calendar/lib/stop-tracking";
import { readCalendarAccessRole, readEventForLink } from "~/calendar/lib/google-event-reads.server";
import {
  orderReaderCandidates,
  type ReaderCandidate,
  type ReaderMeeting,
} from "~/calendar/lib/google-reconcile-read.server";

export const ACCESS_CACHE_MS = 60_000;
const WRITER_ROLES = new Set(["owner", "writer"]);

const cache = new Map<string, { editable: boolean; at: number }>();

export const clearTrackedAccessCache = () => cache.clear();

export type TrackedAccess =
  | { editable: true; linkId: string; calendarId: string; stored: boolean }
  | { editable: false; message: string };

type SourceMeeting = { organizerCalendarId: string | null; googleOrganizerEmail: string | null };

const isGeneralSource = (m: SourceMeeting): boolean => {
  const email = m.googleOrganizerEmail?.toLowerCase();
  return isGeneralCalendarEvent(m.organizerCalendarId) || (!!email && email === generalCalendarId()?.toLowerCase());
};

export async function trackedBlockedMessages(
  meetings: (SourceMeeting & { id: string })[],
): Promise<Map<string, string>> {
  const emails = [
    ...new Set(
      meetings
        .filter((m) => !isGeneralSource(m) && m.googleOrganizerEmail)
        .map((m) => m.googleOrganizerEmail!.toLowerCase()),
    ),
  ];
  const names = new Map<string, string>();
  if (emails.length > 0) {
    const users = await prisma.user.findMany({
      where: {
        daliMember: { isNot: null },
        OR: [
          { daliEmail: { in: emails, mode: "insensitive" } },
          { dartmouthEmail: { in: emails, mode: "insensitive" } },
        ],
      },
      select: { firstName: true, lastName: true, daliEmail: true, dartmouthEmail: true },
    });
    for (const u of users) {
      for (const e of [u.daliEmail, u.dartmouthEmail]) {
        if (e && fullName(u)) names.set(e.toLowerCase(), fullName(u));
      }
    }
  }
  return new Map(
    meetings.map((m) => {
      const email = m.googleOrganizerEmail?.toLowerCase() ?? null;
      return [
        m.id,
        trackedEditBlockedMessage({
          general: isGeneralSource(m) ? generalCalendarName() : null,
          organizer: email ? (names.get(email) ?? email) : null,
        }),
      ];
    }),
  );
}

export async function trackedBlockedMessage(meeting: SourceMeeting & { id: string }): Promise<string> {
  return (await trackedBlockedMessages([meeting])).get(meeting.id)!;
}

export const trackedPassThroughEnabled = () => isFeatureEnabledForEveryone("google-reconcile");

async function linkCanEdit(meeting: ReaderMeeting, cand: ReaderCandidate, general: string | null): Promise<boolean> {
  const key = `${meeting.id}:${cand.linkId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ACCESS_CACHE_MS) return hit.editable;
  const master = await readEventForLink({
    linkId: cand.linkId,
    calendarId: cand.calendarId,
    eventId: cand.stored ? meeting.externalEventId : null,
    iCalUID: meeting.iCalUID,
  });
  let editable = false;
  if (master.status !== "cancelled") {
    const isOrganizer = master.organizerSelf || master.organizerEmail === cand.email;
    const isGuest =
      master.attendeeEmails === null ? cand.calendarId === "primary" : master.attendeeEmails.includes(cand.email);
    editable = isOrganizer || (master.guestsCanModify && isGuest);
    const onOrganizerCalendar =
      (general !== null && cand.calendarId === general) || master.organizerEmail === cand.calendarId.toLowerCase();
    if (!editable && onOrganizerCalendar) {
      const role = await readCalendarAccessRole({ linkId: cand.linkId, calendarId: cand.calendarId });
      editable = role !== null && WRITER_ROLES.has(role);
    }
  }
  cache.set(key, { editable, at: Date.now() });
  return editable;
}

export async function trackedEditAccess(meetingId: string, viewerId: string): Promise<TrackedAccess> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      organizerId: true,
      participantUserIds: true,
      externalEventId: true,
      iCalUID: true,
      organizerCalendarLinkId: true,
      organizerCalendarId: true,
      googleOrganizerEmail: true,
      googleEventOrigin: true,
    },
  });
  if (!meeting) return { editable: false, message: trackedEditBlockedMessage() };
  const blocked = async (): Promise<TrackedAccess> => ({ editable: false, message: await trackedBlockedMessage(meeting) });
  if (!meeting.externalEventId || !(await trackedPassThroughEnabled())) return blocked();

  const links = await prisma.userCalendarLink.findMany({
    where: { userId: viewerId, provider: "Google", enabled: true },
    select: { id: true, userId: true, externalEmail: true },
    take: 10,
  });
  const general = generalCalendarId();
  const candidates = orderReaderCandidates(meeting, links, isGeneralSource(meeting) ? links : [], general);
  for (const cand of candidates) {
    try {
      if (await linkCanEdit(meeting, cand, general)) {
        return { editable: true, linkId: cand.linkId, calendarId: cand.calendarId, stored: cand.stored };
      }
    } catch {
      continue;
    }
  }
  return blocked();
}
