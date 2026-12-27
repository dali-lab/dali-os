import { summarize, type AttendanceStatus } from "~/calendar/lib/attendance-summary";
import type { StatusChoice } from "./StatusMenu";
import type { AttendancePanelData, PanelRow } from "./types";

export type StatusParam = "here" | "absent" | "excused";

export type MarkBody = {
  status?: StatusParam | null;
  late?: boolean;
  note?: string | null;
};

const PARAM: Record<AttendanceStatus, StatusParam> = { Here: "here", Absent: "absent", Excused: "excused" };

export const statusParam = (s: AttendanceStatus | null): StatusParam | null => (s ? PARAM[s] : null);

export function bodyForChoice(choice: Exclude<StatusChoice, "reason">, row: Pick<PanelRow, "status" | "late">): MarkBody {
  switch (choice) {
    case "here":
      return row.status === "Here" ? { status: "here", late: false } : { status: "here" };
    case "here-late":
      return { status: "here", late: true };
    case "absent":
      return { status: "absent" };
    case "excused":
      return { status: "excused" };
  }
}

export function bodyForTap(row: Pick<PanelRow, "status" | "source">): MarkBody | null {
  if (row.status === "Here") return row.source === "Marker" ? { status: null } : null;
  return { status: "here" };
}

export function optimistic(row: PanelRow, body: MarkBody): PanelRow {
  const next = { ...row };
  if (body.status !== undefined) {
    next.status = body.status === null ? null : body.status === "here" ? "Here" : body.status === "absent" ? "Absent" : "Excused";
    if (next.status !== "Here") next.late = false;
    if (next.status !== row.status) next.source = next.status === null ? null : "Marker";
  }
  if (body.late !== undefined) next.late = body.late;
  if (body.note !== undefined) next.reason = body.note?.trim() || null;
  return next;
}

export function needsAbsentConfirm(row: Pick<PanelRow, "status" | "source">): boolean {
  return row.status === "Here" && (row.source === "SelfCheckIn" || row.source === "Scan");
}

export function pendingUserIds(panel: AttendancePanelData): Set<string> {
  return new Set(panel.pendingRequests.map((r) => r.userId));
}

export function gridRows(panel: AttendancePanelData): PanelRow[] {
  const pending = pendingUserIds(panel);
  return panel.rows
    .filter((r) => !pending.has(r.userId))
    .sort((a, b) => Number(a.optional) - Number(b.optional) || a.name.localeCompare(b.name));
}

export function bulkTargets(panel: AttendancePanelData): PanelRow[] {
  const pending = pendingUserIds(panel);
  return panel.rows.filter((r) => r.status === null && !r.optional && !pending.has(r.userId));
}

export function summaryParts(panel: AttendancePanelData): { here: number; of: number; excused: number; late: number } {
  const s = summarize({
    rows: panel.rows.map((r) => ({ userId: r.userId, status: r.status, late: r.late })),
    invitedUserIds: [],
    optionalUserIds: panel.optionalUserIds,
  });
  return { here: s.here, of: s.denominator, excused: s.excused, late: s.late };
}

export function newlyCheckedIn(prev: PanelRow[], next: PanelRow[]): PanelRow[] {
  const before = new Map(prev.map((r) => [r.userId, r.status]));
  return next.filter(
    (r) =>
      r.status === "Here" &&
      before.has(r.userId) &&
      before.get(r.userId) !== "Here" &&
      (r.source === "Scan" || r.source === "SelfCheckIn"),
  );
}

export function tileNote(row: PanelRow, justNow: boolean): { text: string; dot: AttendanceStatus | null } | null {
  if (row.status === "Here") {
    if (row.source === "Scan" || row.source === "SelfCheckIn") {
      return { text: justNow ? "Checked in just now" : "Checked in", dot: null };
    }
    return row.late ? { text: "Late", dot: null } : null;
  }
  if (row.status === "Absent") return { text: "Absent", dot: "Absent" };
  if (row.status === "Excused") return { text: "Excused", dot: "Excused" };
  if (row.optional) return { text: "Optional", dot: null };
  return null;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function relativeAgo(atMs: number, nowMs: number): string {
  const min = Math.floor((nowMs - atMs) / 60_000);
  return min < 1 ? "just now" : `${min} min ago`;
}
