import type { AttendanceSource, AttendanceStatus } from "~/calendar/lib/attendance-summary";
import type { OwnExcuseRequest } from "./excuse-requests";

export type PanelChange = {
  fromStatus: AttendanceStatus | null;
  toStatus: AttendanceStatus | null;
  fromLate: boolean;
  toLate: boolean;
  actorName: string | null;
  reason: string | null;
  source: AttendanceSource;
  /** Null when the viewer may not see this person's times. */
  at: string | null;
};

export type PanelRow = {
  userId: string;
  name: string;
  photoUrl: string | null;
  optional: boolean;
  status: AttendanceStatus | null;
  late: boolean;
  reason: string | null;
  source: AttendanceSource | null;
  markedByUserId: string | null;
  markedByName: string | null;
  /** Only set for viewers who may see this person's times. */
  markedAfterMeeting: boolean;
  checkedInAt: string | null;
  arrivedAt: string | null;
  markedAt: string | null;
  lastChange: PanelChange | null;
  /** How the status before the last change was recorded. */
  before: PanelChange | null;
};

export type PanelRequest = { id: string; userId: string; name: string; reason: string };

export type AttendancePanelData = {
  meetingId: string;
  meetingTitle: string;
  occurrenceStart: string;
  startIso: string;
  endIso: string;
  viewerId: string;
  selfCheckIn: boolean;
  canMark: boolean;
  canSeeTimes: boolean;
  isCoreOrAdmin: boolean;
  isOrganizer: boolean;
  /** Whether this viewer can still change this sitting (the 7-day window, or Core). */
  canChangeNow: boolean;
  changeWindowEndsAt: string;
  rows: PanelRow[];
  optionalUserIds: string[];
  pendingRequests: PanelRequest[];
  /** The viewer's latest "Can't make it" for this sitting, if they sent one. */
  ownRequest?: OwnExcuseRequest | null;
  /** Names for anyone who might appear in a conflict toast. */
  names: Record<string, string>;
};
