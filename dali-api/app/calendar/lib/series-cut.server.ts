import { prisma } from "~/lib/db.server";
import {
  createGoogleCalendarEvent,
  patchGoogleCalendarEvent,
  type GoogleAttendee,
} from "~/calendar/lib/google-calendar.server";
import { CONTINUATION_CUT_KEY, CONTINUES_FROM_KEY } from "~/calendar/lib/google-event-reads.server";
import type { SeriesCut } from "~/calendar/lib/series-cut";

export const GOOGLE_SAVE_FAILED = "Couldn't save to Google Calendar. Try again.";

export type GoogleSplit = { eventId: string; iCalUID: string | null; meetUrl: string | null };

export async function splitSeriesInGoogle(args: {
  meeting: {
    externalEventId: string;
    organizerCalendarLinkId: string;
    organizerCalendarId: string | null;
    recurrenceRule: string;
    videoProvider: string | null;
  };
  cut: SeriesCut;
  title: string;
  durationMinutes: number;
  location: string | null | undefined;
  description: string | null | undefined;
  attendees: GoogleAttendee[];
  timeZone: string;
}): Promise<{ ok: true; split: GoogleSplit | null } | { ok: false; error: string }> {
  const { meeting, cut } = args;
  const link = await prisma.userCalendarLink.findUnique({
    where: { id: meeting.organizerCalendarLinkId },
    select: { id: true, enabled: true },
  });
  if (!link?.enabled) return { ok: true, split: null };
  const base = { linkId: link.id, calendarId: meeting.organizerCalendarId ?? undefined };
  try {
    await patchGoogleCalendarEvent({
      ...base,
      eventId: meeting.externalEventId,
      summary: args.title,
      ...(args.location !== undefined ? { location: args.location } : {}),
      ...(args.description !== undefined ? { description: args.description } : {}),
      recurrenceRule: cut.parentRule,
      attendees: args.attendees,
      sendUpdates: "all",
    });
  } catch (err) {
    console.error(`google series ${meeting.externalEventId}: truncate failed`, err);
    return { ok: false, error: GOOGLE_SAVE_FAILED };
  }
  try {
    const created = await createGoogleCalendarEvent({
      ...base,
      summary: args.title,
      location: args.location || undefined,
      description: args.description || undefined,
      startIso: cut.newFirst.toISOString(),
      endIso: new Date(cut.newFirst.getTime() + args.durationMinutes * 60_000).toISOString(),
      recurrenceRule: cut.continuedRule,
      timeZone: args.timeZone,
      attendees: args.attendees,
      addMeet: meeting.videoProvider === "GoogleMeet",
      sendUpdates: "all",
      privateProperties: {
        [CONTINUES_FROM_KEY]: meeting.externalEventId,
        [CONTINUATION_CUT_KEY]: cut.cut.toISOString(),
      },
    });
    return { ok: true, split: { eventId: created.eventId, iCalUID: created.iCalUID, meetUrl: created.meetUrl } };
  } catch (err) {
    console.error(`google series ${meeting.externalEventId}: continuation insert failed`, err);
    await patchGoogleCalendarEvent({ ...base, eventId: meeting.externalEventId, recurrenceRule: meeting.recurrenceRule }).catch(() => {});
    return { ok: false, error: GOOGLE_SAVE_FAILED };
  }
}
