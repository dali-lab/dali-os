import { summarize } from "~/calendar/lib/attendance-summary";
import type { AttendancePanelData, PanelRow } from "./types";

/** Rows in the shape the here strip and the top-bar count take. */
export function presenceRows(rows: PanelRow[]) {
  return rows.map((r) => ({ userId: r.userId, name: r.name, photoUrl: r.photoUrl, present: r.status === "Here" }));
}

export type HereCount = { here: number; of: number };

/** "X of Y here" for the strip, the top bar and the panel, all from summarize. */
export function hereCount(rows: PanelRow[], optionalUserIds: string[]): HereCount {
  const s = summarize({
    rows: rows.map((r) => ({ userId: r.userId, status: r.status, late: r.late })),
    invitedUserIds: rows.map((r) => r.userId),
    optionalUserIds,
  });
  return { here: s.here, of: s.denominator };
}

/** Stands in on pages with no meeting, so the attendance hook can always mount. */
export const NO_PANEL: AttendancePanelData = {
  meetingId: "",
  meetingTitle: "",
  occurrenceStart: "",
  startIso: new Date(0).toISOString(),
  endIso: new Date(0).toISOString(),
  viewerId: "",
  selfCheckIn: false,
  canMark: false,
  canSeeTimes: false,
  isCoreOrAdmin: false,
  isOrganizer: false,
  canChangeNow: false,
  changeWindowEndsAt: new Date(0).toISOString(),
  rows: [],
  optionalUserIds: [],
  pendingRequests: [],
  ownRequest: null,
  names: {},
};
