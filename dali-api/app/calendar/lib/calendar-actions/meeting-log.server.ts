import { prisma } from "~/lib/db.server";
import { addTimeEntry, deleteTimeEntry, timeEntryResult, updateTimeEntry } from "~/calendar/lib/time-entries.server";
import { removeTimeEntryFromGoogle } from "~/calendar/lib/timesheet-mirror.server";
import { trackExternalEventAsMeeting } from "~/calendar/lib/scheduled-meeting.server";
import {
  attachMeetingNote,
  attachMeetingWhiteboard,
  setMeetingProject,
} from "~/calendar/lib/meeting-artifacts.server";
import { resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { expandOccurrences, parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";
import { meetingNotePath } from "~/lib/note-path.server";
import type { CalendarActionContext, CalendarIntentInput } from "~/calendar/lib/calendar-actions/shared.server";
import { canActOnMeeting } from "~/calendar/lib/calendar-external.server";

export async function handleAddTimeEntry(
  input: CalendarIntentInput<"add-time-entry">,
  { userId }: CalendarActionContext,
): Promise<Response | null> {
  const result = await addTimeEntry(userId, input);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, entry: timeEntryResult(result.entry) });
}

export async function handleUpdateTimeEntry(
  input: CalendarIntentInput<"update-time-entry">,
  { userId }: CalendarActionContext,
): Promise<Response | null> {
  const result = await updateTimeEntry(userId, input);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, entry: timeEntryResult(result.entry) });
}

export async function handleDeleteTimeEntry(
  input: CalendarIntentInput<"delete-time-entry">,
  { userId }: CalendarActionContext,
): Promise<Response | null> {
  const result = await deleteTimeEntry(userId, input.id);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, entry: { id: result.id } });
}

export async function handleToggleMeetingTimeEntry(
  input: CalendarIntentInput<"toggle-meeting-time-entry">,
  { userId, request }: CalendarActionContext,
): Promise<Response | null> {
  // Only a participant (or the organizer) may log the meeting, and only on
  // their own timesheet — userId comes from the session, never the form.
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: input.meetingId },
    select: {
      id: true,
      status: true,
      projectId: true,
      durationMinutes: true,
      selectedAt: true,
      createdAt: true,
      recurrenceRule: true,
      externalEventId: true,
      organizerId: true,
      participantUserIds: true,
      scopeType: true,
    },
  });
  if (!meeting || meeting.status === "Cancelled") {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (!(await canActOnMeeting(meeting, userId, request))) {
    return Response.json({ error: "You weren't invited to this meeting" }, { status: 403 });
  }
  const occurrence = await resolveMeetingOccurrence(meeting, parseOccurrenceParam(input.occurrence));
  const key = { scheduledMeetingId: meeting.id, occurrenceStart: occurrence.originalStart, userId };
  if (!input.onTimesheet) {
    // Clean up the Google mirror event (if any) before removing the row.
    const existing = await prisma.timeEntry.findUnique({
      where: { scheduledMeetingId_occurrenceStart_userId: key },
    });
    if (existing) await removeTimeEntryFromGoogle(existing).catch(() => {});
    await prisma.timeEntry.deleteMany({ where: key });
    return null;
  }
  if (!meeting.selectedAt) {
    return Response.json(
      { error: "This meeting doesn't have a scheduled time yet" },
      { status: 400 },
    );
  }
  const startTime = occurrence.start;
  const endTime = occurrence.end;
  const hours = (endTime.getTime() - startTime.getTime()) / 3_600_000;
  // Same shape attendance produces (`markMeetingAttendance`), minus the
  // MeetingAttendance flip — logging your own hours isn't a claim that the
  // organizer marked you present. The role is left unset: the Timesheet
  // edit popover is where it gets attributed, as with attendance rows.
  // Not mirrored to the DALI Timesheet calendar: a meeting is a real event
  // that already lives on the organizer's/attendees' calendars, so a second
  // copy on the Timesheet calendar would just duplicate it. Meeting-logged
  // time surfaces in DALI as a role accent on the meeting block instead.
  await prisma.timeEntry.upsert({
    where: { scheduledMeetingId_occurrenceStart_userId: key },
    create: {
      ...key,
      source: "Meeting",
      projectId: meeting.projectId,
      date: startTime,
      hours,
      startTime,
      endTime,
    },
    update: { projectId: meeting.projectId, date: startTime, hours, startTime, endTime },
  });
  await logSeriesSiblings(meeting, occurrence, userId);
  return null;
}

// Logging one instance of a recurring meeting logs the rest of the series too:
// every occurrence from the series start through now (or through the clicked
// instance, when that is later). Future occurrences are not fabricated, and
// `skipDuplicates` leaves any already-logged occurrence untouched so a row the
// member has edited keeps its role and hours.
const MAX_SERIES_AUTOLOG = 200;

async function logSeriesSiblings(
  meeting: {
    id: string;
    projectId: string | null;
    selectedAt: Date | null;
    durationMinutes: number;
    recurrenceRule: string | null;
  },
  occurrence: { originalStart: Date; end: Date },
  userId: string,
): Promise<void> {
  if (!meeting.recurrenceRule || !meeting.selectedAt) return;
  const exceptions = await prisma.meetingException.findMany({
    where: { scheduledMeetingId: meeting.id },
    select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
  });
  const windowEnd = new Date(Math.max(Date.now(), occurrence.end.getTime()));
  const siblings = expandOccurrences(meeting, exceptions, meeting.selectedAt, windowEnd)
    .filter((o) => o.originalStart.getTime() !== occurrence.originalStart.getTime())
    .slice(0, MAX_SERIES_AUTOLOG);
  if (siblings.length === 0) return;
  await prisma.timeEntry.createMany({
    data: siblings.map((o) => ({
      scheduledMeetingId: meeting.id,
      occurrenceStart: o.originalStart,
      userId,
      source: "Meeting" as const,
      projectId: meeting.projectId,
      date: o.start,
      hours: (o.end.getTime() - o.start.getTime()) / 3_600_000,
      startTime: o.start,
      endTime: o.end,
    })),
    skipDuplicates: true,
  });
}

export async function handleSetMeetingProject(
  input: CalendarIntentInput<"set-meeting-project">,
  { userId }: CalendarActionContext,
): Promise<Response | null> {
  // setMeetingProject checks organizer/Core + project membership.
  const result = await setMeetingProject({
    meetingId: input.meetingId,
    actorId: userId,
    projectId: input.projectId,
    meetingType: input.meetingType,
    meetingTypeLabel: input.meetingTypeLabel ?? null,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json({ ok: true });
}

export async function handleAddMeetingNote(
  input: CalendarIntentInput<"add-meeting-note">,
  { userId, request }: CalendarActionContext,
): Promise<Response | null> {
  const result = await attachMeetingNote({
    meetingId: input.meetingId,
    actorId: userId,
    occurrence: parseOccurrenceParam(input.occurrence),
    meetingType: input.meetingType,
    meetingTypeLabel: input.meetingTypeLabel ?? null,
    projectId: input.projectId ?? null,
    notebook: input.notebook ?? null,
    request,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json({
    ok: true,
    notePageId: result.notePageId,
    notebookId: result.notebookId,
    createdNotebook: result.createdNotebook,
    seriesNotebookId: result.seriesNotebookId,
    notePath: await meetingNotePath({
      notePageId: result.notePageId,
      notebookId: result.notebookId,
      viewerSub: userId,
      request,
    }),
  });
}

export async function handleAddMeetingWhiteboard(
  input: CalendarIntentInput<"add-meeting-whiteboard">,
  { userId }: CalendarActionContext,
): Promise<Response | null> {
  const result = await attachMeetingWhiteboard({
    meetingId: input.meetingId,
    actorId: userId,
    meetingType: input.meetingType ?? null,
    meetingTypeLabel: input.meetingTypeLabel ?? null,
    projectId: input.projectId ?? null,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json({ ok: true, whiteboardPageId: result.whiteboardPageId });
}

export async function handleTrackEventAsMeeting(
  input: CalendarIntentInput<"track-event-as-meeting">,
  { userId }: CalendarActionContext,
): Promise<Response | null> {
  // Core or someone on the event, re-checked inside — the popover's button
  // is a hint and the server decides.
  const result = await trackExternalEventAsMeeting({
    actorId: userId,
    eventId: input.eventId,
    recurringEventId: input.recurringEventId ?? null,
    linkId: input.linkId,
    calendarId: input.calendarId,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json({ ok: true, meetingId: result.meeting.id });
}
