import { weekdayLabel, type PeriodMeeting } from "./dartmouth-periods";

export type OfferingSession = {
  days: number[];
  startMin: number;
  endMin: number;
  isXHour: boolean;
  building: string | null;
  room: string | null;
  startDate: string | null;
  endDate: string | null;
};

export type OfferingInstructor = {
  netid: string;
  name: string | null;
  isPrimary: boolean;
};

export type OfferingLevel = "Undergrad" | "Grad";

const clock = (min: number) => {
  const h = Math.floor(min / 60) % 12 || 12;
  return `${h}:${String(min % 60).padStart(2, "0")}`;
};

export function sessionsPeriodText(sessions: OfferingSession[]): string | null {
  if (sessions.length === 0) return null;
  return sessions
    .map((s) => `${weekdayLabel(s.days)} ${clock(s.startMin)}-${clock(s.endMin)}${s.isXHour ? " (x-hour)" : ""}`)
    .join(", ");
}

export function sessionLocation(s: { building: string | null; room: string | null }): string | null {
  return [s.building, s.room].map((v) => (v ?? "").trim()).filter(Boolean).join(" ") || null;
}

export function parseSessions(raw: unknown): OfferingSession[] {
  return Array.isArray(raw) ? (raw as OfferingSession[]) : [];
}

export function parseInstructors(raw: unknown): OfferingInstructor[] {
  return Array.isArray(raw) ? (raw as OfferingInstructor[]) : [];
}

export function sessionsToMeetings(sessions: OfferingSession[], includeXHour: boolean): PeriodMeeting[] {
  return sessions
    .filter((s) => includeXHour || !s.isXHour)
    .map((s) => ({
      kind: s.isXHour ? ("xhour" as const) : ("main" as const),
      days: [...s.days],
      startMin: s.startMin,
      endMin: s.endMin,
      location: sessionLocation(s),
      startDate: s.startDate ?? undefined,
      endDate: s.endDate ?? undefined,
    }));
}
