import type { AttendanceRow, SetAttendanceResult } from "~/calendar/lib/attendance-write.server";
import { visibleTime } from "~/calendar/lib/attendance-summary";

export type AttendanceViewer = { viewerId: string; canSeeTimes: boolean };

export function attendanceRowForViewer(row: AttendanceRow, viewer: AttendanceViewer) {
  const time = (t: Date | null) =>
    visibleTime({ viewerId: viewer.viewerId, rowUserId: row.userId, canSeeTimes: viewer.canSeeTimes, time: t });
  return {
    userId: row.userId,
    occurrenceStart: row.occurrenceStart.toISOString(),
    status: row.status,
    present: row.present,
    late: row.late,
    absenceNote: row.absenceNote,
    source: row.source,
    markedByUserId: row.markedByUserId,
    markedAt: time(row.markedAt)?.toISOString() ?? null,
    checkedInAt: time(row.checkedInAt)?.toISOString() ?? null,
    arrivedAt: time(row.arrivedAt)?.toISOString() ?? null,
  };
}

export function attendanceResultResponse(result: SetAttendanceResult, viewer: AttendanceViewer): Response {
  switch (result.kind) {
    case "ok":
      return Response.json({ ok: true, changed: result.changed, attendance: attendanceRowForViewer(result.row, viewer) });
    case "conflict":
      return Response.json(
        { error: "conflict", current: attendanceRowForViewer(result.current, viewer) },
        { status: 409 },
      );
    case "window_closed":
      return Response.json(
        { error: "change_window_closed", endsAt: result.endsAt.toISOString() },
        { status: 403 },
      );
    case "not_found":
      return Response.json({ error: "Not found" }, { status: 404 });
    case "invalid":
      return Response.json({ error: result.error }, { status: 400 });
  }
}
