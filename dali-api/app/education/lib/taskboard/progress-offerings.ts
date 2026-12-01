import { APPLICATION_TZ } from "~/lib/timezone";
import type { OfferingOption } from "~/projects/lib/task-board";
import { ymdFromDate } from "./weeks";

export const OFFERING_SELECT = {
  id: true,
  title: true,
  type: true,
  status: true,
  startsAt: true,
  endsAt: true,
  sessions: { orderBy: { datetime: "asc" as const }, select: { datetime: true } },
} as const;

export type OfferingRow = {
  id: string;
  title: string;
  type: string;
  status: string;
  startsAt: Date | null;
  endsAt: Date | null;
  sessions: { datetime: Date }[];
};

export type TermWindow = { startDate: Date; endDate: Date };

const DAY_MS = 86_400_000;

export function overlapsTerm(row: Pick<OfferingRow, "startsAt" | "endsAt" | "sessions">, term: TermWindow | null): boolean {
  if (!term) return true;
  const from = term.startDate.getTime();
  const to = term.endDate.getTime() + DAY_MS;
  const times = row.sessions.map((s) => s.datetime.getTime());
  if (!row.startsAt && !row.endsAt && times.length === 0) return true;
  if (times.some((t) => t >= from && t < to)) return true;
  const start = row.startsAt?.getTime() ?? row.endsAt?.getTime() ?? null;
  const end = row.endsAt?.getTime() ?? row.startsAt?.getTime() ?? null;
  return start !== null && end !== null && start < to && end >= from;
}

export function toOfferingOption(row: OfferingRow, term: TermWindow | null): OfferingOption {
  return {
    id: row.id,
    name: row.title,
    type: row.type,
    status: row.status,
    startsOn: row.startsAt ? ymdFromDate(row.startsAt, APPLICATION_TZ) : null,
    endsOn: row.endsAt ? ymdFromDate(row.endsAt, APPLICATION_TZ) : null,
    sessions: row.sessions.map((s) => ymdFromDate(s.datetime, APPLICATION_TZ)).sort(),
    thisTerm: overlapsTerm(row, term),
  };
}
