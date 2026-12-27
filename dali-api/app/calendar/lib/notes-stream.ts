import { buildRule } from "~/calendar/lib/meeting-occurrences";
import type { NoteFace } from "~/calendar/components/NoteFaces";

export const PAST_ROWS = 8;
export const PAST_ROWS_EARLIER = 60;
const HORIZON_MS = 400 * 24 * 60 * 60_000;
const SOON_MS = 7 * 24 * 60 * 60_000;

export type StreamRow = {
  originalStart: string;
  startIso: string;
  kind: "upcoming" | "past" | "cancelled";
  soon: boolean;
  noteId: string | null;
  preview: string | null;
};

export type NotesStream = {
  notebook: { id: string; title: string; path: string } | null;
  audience: { sentence: string; people: NoteFace[]; total: number; showFaces: boolean } | null;
  rows: StreamRow[];
  earlierCount: number;
  showingEarlier: boolean;
};

type StreamMeeting = {
  selectedAt: Date | null;
  createdAt: Date;
  durationMinutes: number;
  recurrenceRule: string | null;
  cancelled: boolean;
};

type StreamException = {
  originalStart: Date;
  overrideStart: Date | null;
  overrideDurationMin: number | null;
  cancelled: boolean;
};

type StreamNote = { id: string; meetingOccurrenceStart: Date | null };

function originalStarts(meeting: StreamMeeting, now: Date): Date[] {
  const base = meeting.selectedAt ?? meeting.createdAt;
  const rule = meeting.recurrenceRule && meeting.selectedAt ? buildRule(meeting.recurrenceRule, meeting.selectedAt) : null;
  if (!rule) return [base];
  return rule.between(base, new Date(now.getTime() + HORIZON_MS), true);
}

export function buildStreamRows(input: {
  meeting: StreamMeeting;
  exceptions: StreamException[];
  notes: StreamNote[];
  now: Date;
  pastLimit?: number;
}): { rows: StreamRow[]; earlierCount: number } {
  const { meeting, exceptions, notes, now } = input;
  const pastLimit = input.pastLimit ?? PAST_ROWS;
  const exceptionAt = new Map(exceptions.map((e) => [e.originalStart.getTime(), e]));
  const noteAt = new Map<number, string>();
  for (const n of notes) {
    if (n.meetingOccurrenceStart) noteAt.set(n.meetingOccurrenceStart.getTime(), n.id);
  }

  const keys = new Map<number, Date>();
  for (const d of originalStarts(meeting, now)) keys.set(d.getTime(), d);
  for (const n of notes) {
    if (n.meetingOccurrenceStart) keys.set(n.meetingOccurrenceStart.getTime(), n.meetingOccurrenceStart);
  }

  const all: StreamRow[] = [];
  for (const [key, original] of keys) {
    const ex = exceptionAt.get(key);
    const start = ex?.overrideStart ?? original;
    const end = new Date(start.getTime() + (ex?.overrideDurationMin ?? meeting.durationMinutes) * 60_000);
    const noteId = noteAt.get(key) ?? null;
    const ended = end.getTime() < now.getTime();
    const cancelled = ex?.cancelled === true || (meeting.cancelled && !ended);
    all.push({
      originalStart: original.toISOString(),
      startIso: start.toISOString(),
      kind: cancelled ? "cancelled" : ended ? "past" : "upcoming",
      soon: start.getTime() - now.getTime() <= SOON_MS,
      noteId,
      preview: null,
    });
  }

  const byStart = (a: StreamRow, b: StreamRow) => a.startIso.localeCompare(b.startIso);
  const upcoming = all.filter((r) => r.kind === "upcoming").sort(byStart);
  const history = all
    .filter((r) => r.kind === "past" || (r.kind === "cancelled" && (Date.parse(r.startIso) < now.getTime() || r.noteId)))
    .sort((a, b) => byStart(b, a));
  const next = upcoming[0] ?? null;
  return {
    rows: [...(next ? [next] : []), ...history.slice(0, pastLimit)],
    earlierCount: Math.max(history.length - pastLimit, 0),
  };
}

export function firstLine(text: string, max = 80): string | null {
  const line = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return null;
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
