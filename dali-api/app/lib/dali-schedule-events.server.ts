import { prisma } from "~/lib/db.server";
import { inviteEvent } from "~/education/lib/session-invites";
import { sessionEnd } from "~/education/lib/session-time";
import { interviewJoinUrl, interviewPlace } from "~/hiring/lib/interview-location";
import { interviewIcsUid } from "~/hiring/lib/interview-ics";
import { hiringEventIcsUid } from "~/hiring/lib/hiring-event-ics";
import { listPublicHiringEvents } from "~/hiring/lib/public-hiring-events.server";
import type { ExternalEventDTO } from "~/calendar/lib/types";

const DAY_MS = 86_400_000;

type ScheduleEvent = {
  event: ExternalEventDTO;
  googleEventId: string | null;
  iCalUID: string | null;
};

async function educationSessionEvents(
  userId: string,
  window: { start: Date; end: Date },
  portal: boolean,
): Promise<ScheduleEvent[]> {
  const sessions = await prisma.educationSession.findMany({
    where: {
      datetime: { gte: new Date(window.start.getTime() - DAY_MS), lt: window.end },
      offering: {
        status: { not: "Draft" },
        applications: { some: { applicantUserId: userId, status: "Approved" } },
      },
    },
    orderBy: { datetime: "asc" },
    select: {
      id: true,
      sequence: true,
      title: true,
      datetime: true,
      endsAt: true,
      location: true,
      notes: true,
      inviteEventId: true,
      offering: { select: { id: true, title: true } },
    },
  });
  const base = portal ? "/portal/education" : "/education";
  return sessions
    .filter((s) => sessionEnd(s) > window.start)
    .map((s) => {
      const href = `${base}/${s.offering.id}/hub`;
      const e = inviteEvent(
        { title: s.offering.title, url: href },
        { ...s, inviteSignature: null },
        [],
      );
      return {
        event: {
          startIso: e.startIso,
          endIso: e.endIso,
          title: e.summary,
          color: null,
          writable: false,
          description: s.notes?.trim() || undefined,
          location: e.location || undefined,
          links: [{ label: "Open course", href, kind: "source" as const }],
        },
        googleEventId: s.inviteEventId,
        iCalUID: s.inviteEventId ? `${s.inviteEventId}@google.com` : null,
      };
    });
}

async function interviewEvents(userId: string, window: { start: Date; end: Date }): Promise<ScheduleEvent[]> {
  const interviews = await prisma.interview.findMany({
    where: {
      status: "Scheduled",
      startTime: { lt: window.end },
      endTime: { gt: window.start },
      domainApplication: { application: { userId } },
    },
    orderBy: { startTime: "asc" },
    select: {
      id: true,
      startTime: true,
      endTime: true,
      videoUrl: true,
      zoomJoinUrl: true,
      room: { select: { name: true } },
      domainApplication: { select: { domain: { select: { displayName: true } } } },
    },
  });
  return interviews.map((iv) => {
    const joinUrl = interviewJoinUrl(iv);
    return {
      event: {
        startIso: iv.startTime.toISOString(),
        endIso: iv.endTime.toISOString(),
        title: `DALI interview: ${iv.domainApplication.domain.displayName}`,
        color: null,
        writable: false,
        location: interviewPlace(iv),
        links: [
          ...(joinUrl ? [{ label: "Join video call", href: joinUrl, kind: "video" as const }] : []),
          { label: "Open application", href: "/portal/hiring", kind: "source" as const },
        ],
      },
      googleEventId: null,
      iCalUID: interviewIcsUid(iv.id),
    };
  });
}

async function hiringEvents(window: { start: Date; end: Date }): Promise<ScheduleEvent[]> {
  const events = await listPublicHiringEvents({ from: window.start, to: window.end });
  return events.map((e) => ({
    event: {
      startIso: e.startsAt.toISOString(),
      endIso: e.endsAt.toISOString(),
      title: e.title,
      color: null,
      writable: false,
      location: e.location ?? undefined,
    },
    googleEventId: null,
    iCalUID: hiringEventIcsUid(e.id),
  }));
}

/** DALI-native events (education sessions, interviews) not already on a linked
 *  calendar as the invite DALI sent for them. */
export function withoutInvitedCopies(
  schedule: ScheduleEvent[],
  googleEvents: { eventId?: string | null; iCalUID?: string | null }[],
): ExternalEventDTO[] {
  const eventIds = new Set(googleEvents.map((e) => e.eventId).filter(Boolean));
  const uids = new Set(googleEvents.map((e) => e.iCalUID).filter(Boolean));
  return schedule
    .filter(
      (s) =>
        !(s.googleEventId && eventIds.has(s.googleEventId)) && !(s.iCalUID && uids.has(s.iCalUID)),
    )
    .map((s) => s.event);
}

export async function loadDaliScheduleEvents(
  userId: string,
  window: { start: Date; end: Date },
  opts: { portal: boolean },
): Promise<ScheduleEvent[]> {
  const [sessions, interviews, hiring] = await Promise.all([
    educationSessionEvents(userId, window, opts.portal),
    interviewEvents(userId, window),
    opts.portal ? hiringEvents(window) : Promise.resolve([]),
  ]);
  return [...sessions, ...interviews, ...hiring];
}
