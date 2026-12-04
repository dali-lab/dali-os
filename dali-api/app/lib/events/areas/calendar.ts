import { z } from "zod";
import type { EventDef } from "../types";

const scope = z.enum(["all", "this", "following"]);

export const CALENDAR_EVENTS = {
  "meeting.created": {
    label: "Meeting created",
    area: "calendar",
    entity: "ScheduledMeeting",
    data: z.object({
      source: z.enum(["manual", "booking", "partner", "tracked_external"]),
      recurring: z.boolean(),
      projectId: z.string().nullable(),
    }),
    visibility: "calendar-meeting",
    audit: false,
  },
  "meeting.updated": {
    label: "Meeting changed",
    area: "calendar",
    entity: "ScheduledMeeting",
    data: z.object({
      scope: z.enum(["all", "this", "following", "fields"]),
      field: z.enum(["record_prompt", "attendance_mode", "project", "rooms"]).nullable(),
    }),
    visibility: "calendar-meeting",
    audit: false,
  },
  "meeting.cancelled": {
    label: "Meeting cancelled",
    area: "calendar",
    entity: "ScheduledMeeting",
    data: z.object({ scope }),
    visibility: "calendar-meeting",
    audit: false,
  },
  "meeting.attendance_marked": {
    label: "Meeting attendance marked",
    area: "calendar",
    entity: "MeetingAttendance",
    data: z.object({
      meetingId: z.string(),
      occurrenceStart: z.string(),
      userId: z.string(),
      present: z.boolean(),
    }),
    visibility: "calendar-attendance",
    audit: false,
  },
  "meeting_recording.started": {
    label: "Meeting recording started",
    area: "calendar",
    entity: "MeetingRecording",
    data: z.object({ scheduledMeetingId: z.string().nullable() }),
    visibility: "calendar-recording",
    audit: { action: "recording.start" },
  },
  "meeting_recording.stopped": {
    label: "Meeting recording stopped",
    area: "calendar",
    entity: "MeetingRecording",
    data: z.object({ final: z.boolean(), byOwner: z.boolean() }),
    visibility: "calendar-recording",
    audit: { action: "recording.stop" },
  },
  "meeting_recording.transcribed": {
    label: "Meeting recording transcribed",
    area: "calendar",
    entity: "MeetingRecording",
    data: z.object({}),
    visibility: "calendar-recording",
    audit: false,
  },
  "meeting_recording.failed": {
    label: "Meeting recording failed",
    area: "calendar",
    entity: "MeetingRecording",
    data: z.object({}),
    visibility: "calendar-recording",
    audit: false,
  },
  "meeting_recording.discarded": {
    label: "Meeting recording discarded",
    area: "calendar",
    entity: "MeetingRecording",
    data: z.object({
      ownerId: z.string(),
      scheduledMeetingId: z.string().nullable(),
      reason: z.enum(["user", "stale", "unclaimed", "retention"]),
    }),
    visibility: "calendar-recording",
    audit: { action: "recording.discard" },
  },
  "meeting_recording.notes_enhanced": {
    label: "Meeting notes enhanced",
    area: "calendar",
    entity: "MeetingRecording",
    data: z.object({}),
    visibility: "calendar-recording",
    audit: false,
  },
  "meeting.time_proposed": {
    label: "Meeting time proposed",
    area: "calendar",
    entity: "MeetingTimeProposal",
    data: z.object({ meetingId: z.string(), proposedStart: z.string() }),
    visibility: "calendar-proposal",
    audit: false,
  },
  "meeting.time_proposal_resolved": {
    label: "Meeting time proposal resolved",
    area: "calendar",
    entity: "MeetingTimeProposal",
    data: z.object({
      meetingId: z.string(),
      resolution: z.enum(["Accepted", "Declined"]),
      declinedOthers: z.number().int(),
    }),
    visibility: "calendar-proposal",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
