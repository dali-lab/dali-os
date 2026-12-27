export type AttendanceStatus = "Here" | "Absent" | "Excused";
export type AttendanceSource = "SelfCheckIn" | "Marker" | "Scan" | "System";

export const ATTENDANCE_STATUSES: readonly AttendanceStatus[] = ["Here", "Absent", "Excused"];

export const LATE_CUTOFF_MIN = 10;
export const CHANGE_WINDOW_DAYS = 7;

const MIN_MS = 60_000;
const DAY_MS = 24 * 60 * MIN_MS;

export function defaultLate({
  source,
  at,
  occurrenceStart,
  occurrenceEnd,
  bulk = false,
}: {
  source: AttendanceSource;
  at: Date;
  occurrenceStart: Date;
  occurrenceEnd: Date;
  bulk?: boolean;
}): boolean | null {
  if (source === "System") return false;
  const afterCutoff = at.getTime() > occurrenceStart.getTime() + LATE_CUTOFF_MIN * MIN_MS;
  if (source === "SelfCheckIn") return afterCutoff;
  if (at.getTime() > occurrenceEnd.getTime()) return null;
  if (source === "Marker" && bulk) return false;
  return afterCutoff;
}

export function clampArrival(arrivedAt: Date, occurrenceStart: Date, occurrenceEnd: Date): Date {
  const latest = Math.max(occurrenceStart.getTime(), occurrenceEnd.getTime() - MIN_MS);
  return new Date(Math.min(Math.max(arrivedAt.getTime(), occurrenceStart.getTime()), latest));
}

export type SummaryRow = { userId: string; status: AttendanceStatus | null; late?: boolean };

export type AttendanceSummary = {
  here: number;
  late: number;
  absent: number;
  excused: number;
  notMarked: number;
  optionalNotCounted: number;
  denominator: number;
  rate: number | null;
};

function rosterOf(rows: SummaryRow[], invitedUserIds: Iterable<string>, optionalUserIds: Iterable<string>) {
  const byUser = new Map<string, SummaryRow>();
  for (const id of invitedUserIds) byUser.set(id, { userId: id, status: null });
  for (const row of rows) byUser.set(row.userId, row);
  return { people: [...byUser.values()], optional: new Set(optionalUserIds) };
}

export function summarize({
  rows,
  invitedUserIds,
  optionalUserIds = [],
}: {
  rows: SummaryRow[];
  invitedUserIds: Iterable<string>;
  optionalUserIds?: Iterable<string>;
}): AttendanceSummary {
  const { people, optional } = rosterOf(rows, invitedUserIds, optionalUserIds);
  const s: AttendanceSummary = {
    here: 0,
    late: 0,
    absent: 0,
    excused: 0,
    notMarked: 0,
    optionalNotCounted: 0,
    denominator: 0,
    rate: null,
  };
  for (const p of people) {
    if (p.status === "Here") {
      s.here += 1;
      if (p.late) s.late += 1;
      s.denominator += 1;
    } else if (optional.has(p.userId)) {
      s.optionalNotCounted += 1;
    } else if (p.status === "Excused") {
      s.excused += 1;
    } else {
      if (p.status === "Absent") s.absent += 1;
      else s.notMarked += 1;
      s.denominator += 1;
    }
  }
  s.rate = s.denominator > 0 ? s.here / s.denominator : null;
  return s;
}

export type AttendanceSections<R> = {
  here: R[];
  absent: R[];
  excused: R[];
  notMarked: R[];
  optional: R[];
};

export function attendanceSections<R extends { userId: string; status: AttendanceStatus | null }>({
  rows,
  optionalUserIds = [],
}: {
  rows: R[];
  optionalUserIds?: Iterable<string>;
}): AttendanceSections<R> {
  const optional = new Set(optionalUserIds);
  const out: AttendanceSections<R> = { here: [], absent: [], excused: [], notMarked: [], optional: [] };
  for (const row of rows) {
    if (row.status === "Here") out.here.push(row);
    else if (optional.has(row.userId)) out.optional.push(row);
    else if (row.status === "Absent") out.absent.push(row);
    else if (row.status === "Excused") out.excused.push(row);
    else out.notMarked.push(row);
  }
  return out;
}

export function changeWindowEndsAt(occurrenceEnd: Date): Date {
  return new Date(occurrenceEnd.getTime() + CHANGE_WINDOW_DAYS * DAY_MS);
}

export function canChange({
  canMark,
  isCoreOrAdmin,
  occurrenceEnd,
  now = new Date(),
}: {
  canMark: boolean;
  isCoreOrAdmin: boolean;
  occurrenceEnd: Date;
  now?: Date;
}): boolean {
  if (isCoreOrAdmin) return true;
  return canMark && now.getTime() < changeWindowEndsAt(occurrenceEnd).getTime();
}

export function visibleTime<T extends Date | string>({
  viewerId,
  rowUserId,
  canSeeTimes,
  time,
}: {
  viewerId: string;
  rowUserId: string;
  canSeeTimes: boolean;
  time: T | null | undefined;
}): T | null {
  if (!time) return null;
  return viewerId === rowUserId || canSeeTimes ? time : null;
}
