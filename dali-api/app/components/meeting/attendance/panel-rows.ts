import type { AttendancePanelData, PanelRow } from "./types";

/** Rows in the shape the here strip and the top-bar count take. */
export function presenceRows(rows: PanelRow[]) {
  return rows.map((r) => ({ userId: r.userId, name: r.name, photoUrl: r.photoUrl, present: r.status === "Here" }));
}

/** The people who count toward "X of Y here": everyone except Excused and optional people who didn't come. */
export function countedRows(rows: PanelRow[], optionalUserIds: string[]) {
  const optional = new Set(optionalUserIds);
  return presenceRows(rows.filter((r) => r.status === "Here" || (r.status !== "Excused" && !optional.has(r.userId))));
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
