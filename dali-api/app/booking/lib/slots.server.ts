import { prisma } from "~/lib/db.server";
import { computeFreeIntervals, type Interval, type WorkingHoursDayInput } from "~/calendar/lib/availability.server";
import { fetchBusyEvents } from "~/calendar/lib/google-calendar.server";
import { expandOccurrences } from "~/calendar/lib/meeting-occurrences";
import { expandClassOccurrences } from "~/calendar/lib/class-schedule";
import type { PeriodMeeting } from "~/calendar/lib/dartmouth-periods";
import { APPLICATION_TZ, getZonedYMD, pickUserTimezone } from "~/lib/timezone";
import type { BookingLinkKindName, BookingWindow, Slot, SlotsResult } from "~/booking/lib/types";

const DAY_MS = 24 * 60 * 60_000;
const SCAN_BAND_MS = 7 * DAY_MS;
const DAY_BAND_MS = 36 * 60 * 60_000;

export const DEFAULT_WORKING_HOURS: WorkingHoursDayInput[] = [1, 2, 3, 4, 5].map((dayOfWeek) => ({
  dayOfWeek,
  enabled: true,
  startMinute: 9 * 60,
  endMinute: 17 * 60,
}));

export type ActiveBooking = {
  linkId: string;
  start: Date;
  durationMinutes: number;
  status: "Held" | "Confirmed";
  heldUntil: Date | null;
};

export type SlotLink = {
  id: string;
  kind: BookingLinkKindName;
  seats: number;
  bufferMin: number;
  minNoticeMin: number;
  maxDaysAhead: number;
  dailyCap: number | null;
};

export type ComputeSlotsInput = {
  link: SlotLink;
  durationMin: number;
  rangeStart: Date;
  rangeEnd: Date;
  now: Date;
  hostTimezone: string;
  workingHours: WorkingHoursDayInput[];
  busy: Interval[];
  bookings: ActiveBooking[];
};

export const isActiveBooking = (b: { status: string; heldUntil: Date | null }, now: Date) =>
  b.status === "Confirmed" || (b.status === "Held" && b.heldUntil !== null && b.heldUntil.getTime() > now.getTime());

const slotKey = (start: Date, durationMinutes: number) => `${start.getTime()}|${durationMinutes}`;

export function stepMinutes(durationMin: number): number {
  return durationMin <= 15 ? 15 : 30;
}

export function dayKey(date: Date, timezone: string): string {
  const { year, month, day } = getZonedYMD(date, timezone);
  return `${year}-${month}-${day}`;
}

export function computeSlots(input: ComputeSlotsInput): SlotsResult {
  const { link, durationMin, now, hostTimezone } = input;
  const durationMs = durationMin * 60_000;
  const isOfficeHours = link.kind === "OfficeHours";
  const seats = isOfficeHours ? Math.max(1, link.seats) : 1;

  const earliest = new Date(Math.max(input.rangeStart.getTime(), now.getTime() + link.minNoticeMin * 60_000));
  const latest = new Date(Math.min(input.rangeEnd.getTime(), now.getTime() + link.maxDaysAhead * DAY_MS));
  if (latest.getTime() <= earliest.getTime()) return { durationMin, hostTimezone, slots: [] };

  const active = input.bookings.filter((b) => isActiveBooking(b, now));
  const shared = new Map<string, { start: Date; count: number }>();
  const blocking: Interval[] = [];
  for (const b of active) {
    const end = new Date(b.start.getTime() + b.durationMinutes * 60_000);
    blocking.push({ start: b.start, end });
    if (isOfficeHours && b.linkId === link.id) {
      const key = slotKey(b.start, b.durationMinutes);
      const entry = shared.get(key) ?? { start: b.start, count: 0 };
      entry.count += 1;
      shared.set(key, entry);
    }
  }

  const bookedPerDay = new Map<string, number>();
  for (const b of active) {
    if (b.linkId !== link.id) continue;
    const key = dayKey(b.start, hostTimezone);
    bookedPerDay.set(key, (bookedPerDay.get(key) ?? 0) + 1);
  }
  const dayClosed = (start: Date) =>
    link.dailyCap !== null && (bookedPerDay.get(dayKey(start, hostTimezone)) ?? 0) >= link.dailyCap;

  const { free } = computeFreeIntervals({
    windowStart: earliest,
    windowEnd: latest,
    workingHours: input.workingHours,
    externalBusy: [...input.busy, ...blocking],
    bufferMin: link.bufferMin,
    timezone: hostTimezone,
  });

  const stepMs = stepMinutes(durationMin) * 60_000;
  const byStart = new Map<number, Slot>();
  const push = (start: Date, seatsLeft: number) => {
    byStart.set(start.getTime(), {
      start: start.toISOString(),
      end: new Date(start.getTime() + durationMs).toISOString(),
      seatsLeft,
      full: seatsLeft <= 0,
    });
  };

  for (const interval of free) {
    let t = Math.ceil(interval.start.getTime() / stepMs) * stepMs;
    for (; t + durationMs <= interval.end.getTime(); t += stepMs) {
      const start = new Date(t);
      if (dayClosed(start)) continue;
      push(start, seats);
    }
  }

  for (const [key, entry] of shared) {
    if (!key.endsWith(`|${durationMin}`)) continue;
    const end = entry.start.getTime() + durationMs;
    if (entry.start.getTime() < earliest.getTime() || end > latest.getTime()) continue;
    if (dayClosed(entry.start)) continue;
    push(entry.start, Math.max(0, seats - entry.count));
  }

  const slots = [...byStart.values()]
    .filter((s) => (isOfficeHours ? true : !s.full))
    .sort((a, b) => a.start.localeCompare(b.start));
  return { durationMin, hostTimezone, slots };
}

export function windowsToWorkingHours(windows: BookingWindow[]): WorkingHoursDayInput[] {
  return windows.map((w) => ({ ...w, enabled: true }));
}

export async function loadHostBusy(hostId: string, start: Date, end: Date): Promise<Interval[]> {
  const bandStart = new Date(start.getTime() - SCAN_BAND_MS);
  const bandEnd = new Date(end.getTime() + SCAN_BAND_MS);
  const [google, meetings, classes, rooms] = await Promise.all([
    fetchBusyEvents(hostId, start, end, undefined, undefined, "availability").catch(
      () => [] as { start: string; end: string }[],
    ),
    prisma.scheduledMeeting.findMany({
      where: {
        status: "Confirmed",
        selectedAt: { not: null, lt: bandEnd },
        OR: [{ organizerId: hostId }, { participantUserIds: { has: hostId } }],
      },
      select: {
        selectedAt: true,
        durationMinutes: true,
        recurrenceRule: true,
        exceptions: {
          select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
        },
      },
    }),
    prisma.memberClass.findMany({
      where: {
        userId: hostId,
        storage: "Local",
        term: { startDate: { lte: end }, endDate: { gte: start } },
      },
      select: { meetings: true, term: { select: { startDate: true, endDate: true } } },
    }),
    prisma.roomBooking.findMany({
      where: {
        userId: hostId,
        cancelledAt: null,
        OR: [
          { recurrenceRule: null, start: { lt: end }, end: { gt: start } },
          { recurrenceRule: { not: null }, start: { lt: bandEnd }, seriesEnd: { gt: bandStart } },
        ],
      },
      select: {
        start: true,
        end: true,
        recurrenceRule: true,
        exceptions: {
          select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
        },
      },
    }),
  ]);

  const out: Interval[] = google.map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
  for (const m of meetings) {
    for (const occ of expandOccurrences(m, m.exceptions, bandStart, bandEnd)) out.push({ start: occ.start, end: occ.end });
  }
  for (const c of classes) {
    const occurrences = expandClassOccurrences(
      c.meetings as unknown as PeriodMeeting[],
      c.term.startDate,
      c.term.endDate,
      start,
      end,
    );
    for (const o of occurrences) out.push({ start: new Date(o.startIso), end: new Date(o.endIso) });
  }
  for (const r of rooms) {
    const durationMinutes = (r.end.getTime() - r.start.getTime()) / 60_000;
    const occurrences = expandOccurrences(
      { selectedAt: r.start, durationMinutes, recurrenceRule: r.recurrenceRule },
      r.exceptions,
      bandStart,
      bandEnd,
    );
    for (const occ of occurrences) out.push({ start: occ.start, end: occ.end });
  }
  return out.filter((i) => i.end.getTime() > start.getTime() && i.start.getTime() < end.getTime());
}

export type SlotLinkRow = SlotLink & {
  ownerId: string;
  useWorkingHours: boolean;
  windows: unknown;
};

export async function loadWorkingHours(link: Pick<SlotLinkRow, "ownerId" | "useWorkingHours" | "windows">) {
  if (!link.useWorkingHours) return windowsToWorkingHours((link.windows as BookingWindow[]) ?? []);
  const rows = await prisma.workingHoursDay.findMany({ where: { userId: link.ownerId } });
  if (rows.length === 0) return DEFAULT_WORKING_HOURS;
  return rows.map((r) => ({
    dayOfWeek: r.dayOfWeek,
    enabled: r.enabled,
    startMinute: r.startMinute,
    endMinute: r.endMinute,
  }));
}

export async function loadHostTimezone(ownerId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: ownerId }, select: { timeZone: true } });
  return pickUserTimezone(user?.timeZone, APPLICATION_TZ);
}

export async function loadActiveBookings(
  ownerId: string,
  start: Date,
  end: Date,
  excludeBookingId?: string,
): Promise<ActiveBooking[]> {
  const rows = await prisma.booking.findMany({
    where: {
      link: { ownerId },
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      status: { in: ["Held", "Confirmed"] },
      startTime: { lt: end },
      OR: [{ status: "Confirmed" }, { heldUntil: { gt: new Date() } }],
    },
    select: { linkId: true, startTime: true, durationMinutes: true, status: true, heldUntil: true },
  });
  return rows
    .filter((r) => r.startTime.getTime() + r.durationMinutes * 60_000 > start.getTime())
    .map((r) => ({
      linkId: r.linkId,
      start: r.startTime,
      durationMinutes: r.durationMinutes,
      status: r.status as "Held" | "Confirmed",
      heldUntil: r.heldUntil,
    }));
}

export async function loadSlots(
  link: SlotLinkRow,
  opts: { durationMin: number; rangeStart: Date; rangeEnd: Date; now?: Date; excludeBookingId?: string },
): Promise<SlotsResult> {
  const now = opts.now ?? new Date();
  const [hostTimezone, workingHours, busy, bookings] = await Promise.all([
    loadHostTimezone(link.ownerId),
    loadWorkingHours(link),
    loadHostBusy(
      link.ownerId,
      new Date(opts.rangeStart.getTime() - link.bufferMin * 60_000),
      new Date(opts.rangeEnd.getTime() + link.bufferMin * 60_000),
    ),
    loadActiveBookings(
      link.ownerId,
      new Date(opts.rangeStart.getTime() - DAY_BAND_MS),
      new Date(opts.rangeEnd.getTime() + DAY_BAND_MS),
      opts.excludeBookingId,
    ),
  ]);
  return computeSlots({
    link,
    durationMin: opts.durationMin,
    rangeStart: opts.rangeStart,
    rangeEnd: opts.rangeEnd,
    now,
    hostTimezone,
    workingHours,
    busy,
    bookings,
  });
}

export async function calendarCoverage(ownerId: string): Promise<{ connected: boolean; syncError: boolean }> {
  const links = await prisma.userCalendarLink.findMany({
    where: { userId: ownerId, provider: "Google", enabled: true },
    select: { syncError: true },
  });
  return { connected: links.length > 0, syncError: links.some((l) => l.syncError != null) };
}
