// Pure layer builders for the unified calendar.
//
// Each builder turns loader data into positioned EventBlocks, bucketed by day
// column, using the exact placement logic the legacy per-tab grids use. The
// unified screen toggles layers on/off and merges the enabled ones into one
// WeekGrid — so "personal blocks", "linked (Google) calendars", "meetings" and
// "logged time" become toggleable colored layers instead of separate tabs.
//
// Builders are range-agnostic: they place blocks into whatever `days` array
// they're given (7 for a week, 1 for a day, a full month for the month grid),
// so the same functions feed every view.

import { getZonedHourFraction, getZonedYMD, zonedDayStartUtc } from "~/lib/timezone";
import type { EventBlock, ExternalEventDTO, LoaderData, TimeEntryDTO } from "./types";
import { isTrackedMeeting, trackedEditBlockedMessage } from "./stop-tracking";
import {
  EVENT_CORAL,
  UNASSIGNED_ROLE_KEY,
  nominalDayRange,
  roleColor,
  timeEntryRoleKey,
  timeEntryIssue,
} from "./event-block";

/** One column of the grid — a single calendar day, in UTC-anchored form. */
export type GridDay = { dayOfWeek: number; num: number; dateUtc: Date };

/** The toggleable layers, in panel order. "workingHours" is a background layer
 *  (stripes), handled separately from these event layers. */
export type LayerKey = "external" | "logged";

export type LayerVisibility = Record<LayerKey, boolean> & { workingHours: boolean };

export const DEFAULT_LAYER_VISIBILITY: LayerVisibility = {
  workingHours: true,
  external: true,
  // Logged time is the niche, retrospective view — off until you ask for it.
  logged: false,
};

/** Build the day columns for a view: `count` consecutive days from `startIso`
 *  (midnight-aligned UTC instants, matching the loader's week window). */
export function buildGridDays(startIso: string, count: number, timezone?: string): GridDay[] {
  const instant = new Date(startIso);
  const start = timezone && startsOnPreviousUtcDate(instant, timezone) ? new Date(instant.getTime() + 86_400_000) : instant;
  return Array.from({ length: count }).map((_, i) => {
    const d = new Date(start.getTime() + i * 86_400_000);
    return { dayOfWeek: d.getUTCDay(), num: d.getUTCDate(), dateUtc: d };
  });
}

/** Local midnight east of UTC falls on the previous UTC date, which would label the first column a day early. */
function startsOnPreviousUtcDate(instant: Date, timezone: string): boolean {
  const local = getZonedYMD(instant, timezone);
  return Date.UTC(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate()) < Date.UTC(local.year, local.month - 1, local.day);
}

/** The real UTC instants bounding one grid column, in `timezone`. The next
 *  day's midnight (not start + 24h) so DST days keep their true length. */
function dayBoundsUtc(day: GridDay, timezone: string): { startMs: number; endMs: number } {
  const d = day.dateUtc;
  const next = new Date(d.getTime() + 86_400_000);
  return {
    startMs: zonedDayStartUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), timezone).getTime(),
    endMs: zonedDayStartUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timezone).getTime(),
  };
}

/** A block's height in clock hours. The grid's rows are clock hours, so a DST
 *  day's extra or missing hour can't be counted. Real time is the fallback for a
 *  range the clock can't measure: past the column, or inside the repeated hour. */
function clockDuration(startMs: number, endMs: number, startHour: number, dayEndMs: number, timezone: string): number {
  const elapsed = (endMs - startMs) / 3_600_000;
  if (endMs > dayEndMs) return elapsed;
  const endHour = endMs === dayEndMs ? 24 : getZonedHourFraction(new Date(endMs), timezone);
  return endHour > startHour ? endHour - startHour : elapsed;
}

/** Place one block into its day column(s), timezone-correct. A range that runs
 *  past midnight is cut at the day boundary and continued in the next visible
 *  column — otherwise an overnight event draws as one block that overflows the
 *  bottom of the grid and stretches past the midnight line. Silently drops
 *  blocks that fall outside the visible `days`. Mirrors the legacy grids'
 *  `placeBlock`. */
export function placeBlock(
  days: GridDay[],
  timezone: string,
  startIso: string,
  endIso: string,
  block: Omit<EventBlock, "startHour" | "duration">,
  into: Record<number, EventBlock[]>,
): void {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  // A degenerate range (end <= start) still draws on the day it starts.
  const rangeEnd = Math.max(end, start);

  for (let dayIdx = 0; dayIdx < days.length; dayIdx++) {
    const { startMs, endMs } = dayBoundsUtc(days[dayIdx], timezone);
    const segStart = Math.max(start, startMs);
    const segEnd = Math.min(rangeEnd, endMs);
    if (segEnd < segStart) continue;
    // Zero-length overlap is a real block only on the day the range starts on;
    // elsewhere it just means the range touches this column's edge.
    if (segEnd === segStart && !(start >= startMs && start < endMs)) continue;

    const startHour = getZonedHourFraction(new Date(segStart), timezone);
    const duration = clockDuration(segStart, segEnd, startHour, endMs, timezone);
    const clipped = segStart > start || segEnd < end;

    const placed: EventBlock = {
      ...block,
      startHour,
      duration,
      // The move/resize math maps block geometry straight back onto the event's
      // real start/end, so a clipped segment can't be dragged.
      ...(clipped ? { onMoveResize: undefined } : {}),
    };
    // Buffers hang outside the body, so they clip at the day edges too.
    if (block.bufferBefore !== undefined) {
      placed.bufferBefore = segStart > start ? 0 : Math.min(block.bufferBefore, startHour);
    }
    if (block.bufferAfter !== undefined) {
      placed.bufferAfter = segEnd < end ? 0 : Math.min(block.bufferAfter, 24 - startHour - duration);
    }

    if (!into[dayIdx]) into[dayIdx] = [];
    into[dayIdx].push(placed);
  }
}

/** Resolve an ISO range to grid coordinates ({dayIdx, startHour, endHour}) —
 *  the inverse of placeBlock, for anchoring an editor on an existing block. */
export function toGridRange(
  days: GridDay[],
  timezone: string,
  startIso: string,
  endIso: string,
): { dayIdx: number; startHour: number; endHour: number } {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const ymd = getZonedYMD(start, timezone);
  const dayEnd = zonedDayStartUtc(ymd.year, ymd.month, ymd.day + 1, timezone);
  const startHour = getZonedHourFraction(start, timezone);
  const endHour = startHour + clockDuration(start.getTime(), end.getTime(), startHour, dayEnd.getTime(), timezone);
  const dayIdx = days.findIndex(
    (d) =>
      d.dateUtc.getUTCFullYear() === ymd.year &&
      d.dateUtc.getUTCMonth() + 1 === ymd.month &&
      d.dateUtc.getUTCDate() === ymd.day,
  );
  return { dayIdx, startHour, endHour };
}

/** One event as the grid draws it: the copy that wins, plus every copy that
 *  converged onto it. Anything keyed by event id (logged hours) has to be read
 *  across the whole group, or it goes missing the moment a different copy wins. */
export type ConvergedEvent = {
  event: ExternalEventDTO;
  /** Every converged copy's Google id, the drawn one included. */
  eventIds: string[];
};

/** The instant an event starts/ends, for comparison. Google returns
 *  `dateTime` verbatim — with each *calendar's* own UTC offset — so two copies
 *  of one invite come back as different strings for the same moment whenever
 *  the two accounts' calendars sit in different time zones, or after DALI
 *  rewrites its copy in the lab zone (see writeEventWorkLog). Comparing the
 *  strings missed those, which is what drew a marked-as-work event twice on the
 *  Timesheet grid. Unparseable values fall back to the raw string. */
function instantKey(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? iso : String(ms);
}

/** The external events to draw: hidden calendars dropped, then one copy per
 *  event. The same event on several linked calendars (an invite on two
 *  accounts, a shared calendar) arrives once per calendar — collapse copies
 *  with the same title and time, keeping the most actionable one (editable,
 *  then one carrying an RSVP). Filtering first means hiding one calendar still
 *  leaves the event visible from another. DALI blocks are never merged. */
export function convergedExternalEvents(
  events: ExternalEventDTO[],
  hiddenCalendarIds?: Set<string>,
): ConvergedEvent[] {
  const rank = (e: ExternalEventDTO) => (e.writable && e.eventId ? 2 : 0) + (e.rsvp ? 1 : 0);
  const out: ConvergedEvent[] = [];
  const slot = new Map<string, number>();
  for (const e of events) {
    if (hiddenCalendarIds && e.calendarId && hiddenCalendarIds.has(e.calendarId)) continue;
    const ids = e.eventId ? [e.eventId] : [];
    if (e.manualBlockId) {
      out.push({ event: e, eventIds: ids });
      continue;
    }
    const key = `${e.allDay ? 1 : 0}|${instantKey(e.startIso)}|${instantKey(e.endIso)}|${e.title.trim().toLowerCase()}`;
    const at = slot.get(key);
    if (at === undefined) {
      slot.set(key, out.length);
      out.push({ event: e, eventIds: ids });
      continue;
    }
    const group = out[at];
    group.eventIds.push(...ids);
    if (rank(e) > rank(group.event)) group.event = e;
  }
  return out;
}

/** Just the drawn copies — what every layer builder places on the grid. */
export function visibleExternalEvents(
  events: ExternalEventDTO[],
  hiddenCalendarIds?: Set<string>,
): ExternalEventDTO[] {
  return convergedExternalEvents(events, hiddenCalendarIds).map((g) => g.event);
}

/** calendarId → human label ("Account · Primary"), for an event's source line. */
export function calendarLabels(data: LoaderData): Map<string, string> {
  const labels = new Map<string, string>();
  for (const link of data.calendarLinks) {
    if (link.provider !== "Google" || !link.subCalendars) continue;
    const account = link.displayName || link.externalEmail || "Google";
    for (const sub of link.subCalendars) {
      labels.set(sub.id, `${account} · ${sub.primary ? "Primary" : sub.summary}`);
    }
  }
  return labels;
}

/** The calendar event a time entry's hours belong to: the event it was logged
 *  against, or the one occurrence of the DALI meeting it came from. Null for a
 *  standalone entry, and when the event isn't among the loaded ones. */
export function linkedEventFor(t: TimeEntryDTO, events: ExternalEventDTO[]): ExternalEventDTO | null {
  if (t.sourceEventId) return events.find((e) => e.eventId === t.sourceEventId) ?? null;
  if (!t.scheduledMeetingId || !t.occurrenceStart) return null;
  const occurrence = new Date(t.occurrenceStart).getTime();
  return (
    events.find(
      (e) =>
        e.meeting?.meetingId === t.scheduledMeetingId &&
        new Date(e.meeting.occurrenceStart).getTime() === occurrence,
    ) ?? null
  );
}

function addMeetTarget(e: ExternalEventDTO): EventBlock["addMeet"] {
  if (e.pending || !e.eventId || !e.linkId || !e.calendarId) return undefined;
  if (e.links?.some((l) => l.kind === "video")) return undefined;
  const allowed = isTrackedMeeting(e.meeting)
    ? e.writable && e.meeting?.trackedEdit?.passThrough
    : e.meeting
      ? e.meeting.canInvite
      : e.writable;
  if (!allowed) return undefined;
  return {
    eventId: e.eventId,
    recurringEventId: e.recurringEventId ?? null,
    iCalUID: e.iCalUID ?? null,
    linkId: e.linkId,
    calendarId: e.calendarId,
  };
}

/** External (Google/Outlook) events — real titles + per-calendar colour.
 *  `hiddenCalendarIds` hides individual calendars on the grid (display only —
 *  the events are still fetched; disabling a calendar entirely is a Settings
 *  concern). */
export function buildExternalLayer(
  data: LoaderData,
  days: GridDay[],
  hiddenCalendarIds?: Set<string>,
  onEdit?: (e: ExternalEventDTO, anchor?: DOMRect) => void,
  onMoveResize?: (e: ExternalEventDTO, startHour: number, endHour: number, dayIdx?: number) => void,
  onDuplicate?: (e: ExternalEventDTO, anchor?: DOMRect) => void,
  onDelete?: (e: ExternalEventDTO) => void,
  /** Role accents keyed by eventId, from buildLoggedSourceIndex().byEvent — an
   *  event marked as work wears its role colour and hours here rather than
   *  being shadowed by a duplicate logged-time block. Pass only when the
   *  logged layer is on; omitted, events draw plain. */
  loggedAccents?: Map<string, LoggedAccent>,
): Record<number, EventBlock[]> {
  const calNames = calendarLabels(data);
  const into: Record<number, EventBlock[]> = {};
  for (const e of visibleExternalEvents(data.externalEvents, hiddenCalendarIds)) {
    if (e.allDay) continue; // all-day events render in the band, not the grid
    const editable = e.writable && Boolean(e.eventId);
    const locked = isTrackedMeeting(e.meeting) && !e.meeting?.trackedEdit?.passThrough;
    placeBlock(
      days,
      data.timezone,
      e.startIso,
      e.endIso,
      {
        label: e.title,
        className: e.color ? "" : EVENT_CORAL,
        bgColor: e.color ?? undefined,
        borderClassName: e.color ? undefined : "border-accent-coral-light",
        location: e.location,
        description: e.description,
        organizerName: e.organizerName,
        attendees: e.attendees,
        links: e.links,
        calendarLabel: e.calendarId ? calNames.get(e.calendarId) : undefined,
        recurring: Boolean(e.recurringEventId),
        unanswered: e.rsvp === "Pending",
        pending: e.pending,
        meeting: e.meeting,
        trackable:
          e.canTrackAsMeeting && e.eventId && e.linkId && e.calendarId
            ? {
                eventId: e.eventId,
                recurringEventId: e.recurringEventId ?? null,
                linkId: e.linkId,
                calendarId: e.calendarId,
              }
            : undefined,
        addMeet: addMeetTarget(e),
        // The RSVP control needs the event's identity to write back to Google;
        // an event the viewer isn't a guest on carries no rsvp and gets none.
        rsvp:
          e.rsvp && e.eventId && e.linkId
            ? {
                via: "google" as const,
                status: e.rsvp,
                eventId: e.eventId,
                linkId: e.linkId,
                calendarId: e.calendarId ?? null,
                recurringEventId: e.recurringEventId ?? null,
                iCalUID: e.iCalUID ?? null,
              }
            : undefined,
        loggedAccent: e.eventId ? loggedAccents?.get(e.eventId) : undefined,
        roleKeys: e.eventId ? loggedAccents?.get(e.eventId)?.roleKeys : undefined,
        issue:
          e.eventId && loggedAccents?.get(e.eventId)?.incomplete
            ? "Logged time is missing a role or a note"
            : undefined,
        // Editable Google events (writable + flag on) get Edit / Duplicate /
        // Delete affordances in the detail popover and can be dragged. A meeting
        // the viewer manages is also editable even when its Google copy isn't
        // theirs to write (Core, or an invitee-organizer): the edit routes
        // through the DALI update path, which patches Google via the organizer.
        onEdit:
          onEdit && (editable || e.meeting?.canInvite)
            ? (anchor) => onEdit(e, anchor)
            : undefined,
        editLockedReason: locked ? (e.meeting?.trackedEdit?.message ?? trackedEditBlockedMessage()) : undefined,
        onMoveResize: onMoveResize && editable && !locked ? (s, en, di) => onMoveResize(e, s, en, di) : undefined,
        onDuplicate: onDuplicate && editable ? (anchor) => onDuplicate(e, anchor) : undefined,
        onDelete: onDelete && editable ? () => onDelete(e) : undefined,
      },
      into,
    );
  }
  return into;
}

/** Bucket all-day external events into the day columns they cover (end is
 *  exclusive, Google-style), for the grid's all-day band. Honours the same
 *  per-calendar visibility as the timed layer. */
export function buildAllDayItems(
  data: LoaderData,
  days: GridDay[],
  hiddenCalendarIds?: Set<string>,
): Record<number, ExternalEventDTO[]> {
  const into: Record<number, ExternalEventDTO[]> = {};
  for (const e of visibleExternalEvents(data.externalEvents, hiddenCalendarIds)) {
    if (!e.allDay) continue;
    const start = new Date(e.startIso).getTime();
    const end = new Date(e.endIso).getTime(); // exclusive
    days.forEach((d, idx) => {
      // Compare civil dates, not raw instants: `dateUtc` is anchored at the
      // viewer's *local* midnight (04:00Z in EDT), while an all-day event is
      // stored at UTC midnight. Comparing those directly makes the event's start
      // fall into the previous column, so e.g. Labor Day (Sep 7) bleeds onto Sun
      // Sep 6. Re-anchoring the column to UTC midnight of its own date lines both
      // sides up on the same civil calendar.
      const dayMs = Date.UTC(d.dateUtc.getUTCFullYear(), d.dateUtc.getUTCMonth(), d.dateUtc.getUTCDate());
      const nextMs = dayMs + 86_400_000;
      // The day overlaps [start, end): the event covers this column.
      if (start < nextMs && end > dayMs) {
        (into[idx] ??= []).push(e);
      }
    });
  }
  return into;
}

/** All-day external events as EventBlocks, bucketed by day, for the month and
 *  agenda views — those render everything through one merged EventBlock map and
 *  have no all-day band, so without this they'd drop all-day events entirely. The
 *  week/day grid instead shows them in its dedicated band (buildAllDayItems), so
 *  this layer is merged only for month/agenda. Reuses the same civil-date
 *  bucketing, so a single-day holiday sits on exactly one day. */
export function buildAllDayLayer(
  data: LoaderData,
  days: GridDay[],
  hiddenCalendarIds?: Set<string>,
  onEdit?: (e: ExternalEventDTO, anchor?: DOMRect) => void,
): Record<number, EventBlock[]> {
  const into: Record<number, EventBlock[]> = {};
  const items = buildAllDayItems(data, days, hiddenCalendarIds);
  for (const [idx, evs] of Object.entries(items)) {
    into[Number(idx)] = evs.map((e) => ({
      // A nominal full-day span so it sorts to the top of the day (startHour 0)
      // in both views, which key their ordering off startHour.
      startHour: 0,
      duration: 24,
      allDay: true,
      label: e.title,
      className: e.color ? "" : EVENT_CORAL,
      bgColor: e.color ?? undefined,
      borderClassName: e.color ? undefined : "border-accent-coral-light",
      location: e.location,
      unanswered: e.rsvp === "Pending",
      onEdit: onEdit && e.writable && e.eventId ? (anchor) => onEdit(e, anchor) : undefined,
    }));
  }
  return into;
}

/** A role accent for an event that's also logged as work — the colour + total
 *  logged hours, keyed by the source event so the block can show it in place of
 *  a duplicate logged-time block. */
export type LoggedAccent = { color: string; hours: number; incomplete?: boolean; roleKeys: string[] };

/** Logged work grouped by the on-grid thing it came from — a meeting, or the
 *  calendar event it was logged against — so something that is *also* logged
 *  shows a role accent on its own block instead of a second overlapping one.
 *  Honours `excludedRoleKeys`: a filtered-out role annotates nothing. Colour
 *  follows the first bucket seen; hours sum.
 *
 *  `roleColors` are the user's per-role overrides, so the accent stripe is the
 *  same colour the role wears everywhere else on the grid. */
export function buildLoggedSourceIndex(
  data: LoaderData,
  excludedRoleKeys?: Set<string>,
  roleColors?: Record<string, string>,
): { byMeeting: Map<string, LoggedAccent>; byEvent: Map<string, LoggedAccent> } {
  const byMeeting = new Map<string, LoggedAccent>();
  const byEvent = new Map<string, LoggedAccent>();
  for (const t of data.timeEntries) {
    const roleKey = timeEntryRoleKey(t);
    if (excludedRoleKeys?.has(roleKey)) continue;
    const into = t.scheduledMeetingId ? byMeeting : t.sourceEventId ? byEvent : null;
    const id = t.scheduledMeetingId ?? t.sourceEventId;
    if (!into || !id) continue;
    const prev = into.get(id);
    const color = prev?.color ?? roleColors?.[roleKey] ?? roleColor(roleKey).dot;
    into.set(id, {
      color,
      hours: (prev?.hours ?? 0) + t.hours,
      roleKeys: prev?.roleKeys.includes(roleKey) ? prev.roleKeys : [...(prev?.roleKeys ?? []), roleKey],
      // The source block draws no entry block of its own, so it has to carry
      // the warning for the hours it stands in for.
      incomplete: Boolean(prev?.incomplete) || timeEntryIssue(t) !== null,
    });
  }
  return { byMeeting, byEvent };
}

/** Timesheet view: the events that are *work* — the ones hours were logged
 *  against, keyed by `buildLoggedSourceIndex().byEvent`. Feeding the layer
 *  builders this narrowed data is what makes "View timesheet" a way of looking
 *  at the grid rather than another overlay: an ordinary calendar event (a
 *  class, an appointment, a meeting nobody logged) drops out of the grid and
 *  the all-day band alike, and what's left is work.
 *
 *  Converges first, then narrows, so the Timesheet draws exactly what the
 *  Calendar draws. Narrowing first read each copy on its own: hours logged
 *  against one account's copy kept that copy, the other account's copy could
 *  keep itself through its own entry, and the grid drew the pair the Calendar
 *  had already collapsed into one. It also returns the accents rebased onto the
 *  drawn copy — the hours belong to the event, not to whichever copy of it the
 *  entry happens to name, so a group's hours sum onto the one block. */
export function workEventsOnly(
  data: LoaderData,
  byEvent: Map<string, LoggedAccent>,
  hiddenCalendarIds?: Set<string>,
): { data: LoaderData; accents: Map<string, LoggedAccent> } {
  const externalEvents: ExternalEventDTO[] = [];
  const accents = new Map<string, LoggedAccent>();
  for (const { event, eventIds } of convergedExternalEvents(data.externalEvents, hiddenCalendarIds)) {
    if (!event.eventId) continue;
    let merged: LoggedAccent | null = null;
    for (const id of eventIds) {
      const accent = byEvent.get(id);
      if (!accent) continue;
      merged = merged
        ? {
            color: merged.color,
            hours: merged.hours + accent.hours,
            incomplete: Boolean(merged.incomplete || accent.incomplete),
            roleKeys: [...new Set([...merged.roleKeys, ...accent.roleKeys])],
          }
        : accent;
    }
    if (!merged) continue;
    externalEvents.push(event);
    accents.set(event.eventId, merged);
  }
  return { data: { ...data, externalEvents }, accents };
}

/** A time entry resolved to a concrete ISO range: its real times when set,
 *  else a nominal same-day slot so untimed entries still render somewhere. */
export function timeEntryRange(t: TimeEntryDTO, timezone: string): { startIso: string; endIso: string } {
  return t.startTime && t.endTime
    ? { startIso: t.startTime, endIso: t.endTime }
    : nominalDayRange(t.date, t.hours, timezone);
}

/** Logged-time layer — role-coloured TimeEntry blocks. `excludedRoleKeys` hides
 *  filtered role buckets; `onEntryClick` (optional) makes each block open its
 *  editor. */
export function buildLoggedTimeLayer(
  data: LoaderData,
  days: GridDay[],
  opts: {
    excludedRoleKeys?: Set<string>;
    onEntryClick?: (t: TimeEntryDTO, startIso: string, endIso: string) => void;
    onEntryRetime?: (t: TimeEntryDTO, startIso: string, startHour: number, endHour: number, dayIdx?: number) => void;
    /** Skip entries whose source is already drawn by another layer — the
     *  source block carries a `loggedAccent` instead — so a logged meeting or a
     *  work-marked event doesn't draw a duplicate overlapping block on top of
     *  itself, swallowing the click that would open it. Standalone entries, and
     *  ones whose source layer is hidden, still draw their own block. */
    suppressSourced?: { meetings: boolean; events: boolean };
    /** Per-role colour overrides, keyed like `timeEntryRoleKey` ("Type:id").
     *  A hex here wins over the hashed palette so a role reads the same colour
     *  everywhere the user assigned it. */
    roleColors?: Record<string, string>;
  } = {},
): Record<number, EventBlock[]> {
  const into: Record<number, EventBlock[]> = {};
  for (const t of data.timeEntries) {
    const roleKey = timeEntryRoleKey(t);
    if (opts.excludedRoleKeys?.has(roleKey)) continue;
    if (opts.suppressSourced?.meetings && t.scheduledMeetingId) continue;
    if (opts.suppressSourced?.events && t.sourceEventId) continue;
    const { startIso, endIso } = timeEntryRange(t, data.timezone);
    const bgColor = opts.roleColors?.[roleKey] ?? roleColor(roleKey).hex;
    placeBlock(
      days,
      data.timezone,
      startIso,
      endIso,
      {
        label: t.source === "Meeting" ? t.note || "Meeting" : t.note || "Time entry",
        className: "",
        bgColor,
        issue: timeEntryIssue(t) ?? undefined,
        roleKeys: [roleKey],
        onClick: opts.onEntryClick ? () => opts.onEntryClick!(t, startIso, endIso) : undefined,
        onMoveResize:
          opts.onEntryRetime && !t.id.startsWith("pending:")
            ? (s, en, di) => opts.onEntryRetime!(t, startIso, s, en, di)
            : undefined,
      },
      into,
    );
  }
  return into;
}

/** Fade every block that isn't showing `roleKey`'s hours. A null key leaves the map as is. */
export function highlightRole(
  byDay: Record<number, EventBlock[]>,
  roleKey: string | null,
): Record<number, EventBlock[]> {
  if (!roleKey) return byDay;
  const out: Record<number, EventBlock[]> = {};
  for (const [dayIdx, blocks] of Object.entries(byDay)) {
    out[Number(dayIdx)] = blocks.map((b) => (b.roleKeys?.includes(roleKey) ? b : { ...b, dimmed: true }));
  }
  return out;
}

/** Merge several layers' day-bucketed blocks into one map for a single grid. */
export function mergeLayers(...layers: Record<number, EventBlock[]>[]): Record<number, EventBlock[]> {
  const out: Record<number, EventBlock[]> = {};
  for (const layer of layers) {
    for (const [dayIdx, blocks] of Object.entries(layer)) {
      const idx = Number(dayIdx);
      if (!out[idx]) out[idx] = [];
      out[idx].push(...blocks);
    }
  }
  return out;
}

/** One swatch per enabled, coloured sub-calendar — the layer panel's color key
 *  for linked calendars. Deduped by colour. */
export function externalCalendarLegend(data: LoaderData): { swatch: string; label: string }[] {
  const legend: { swatch: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const link of data.calendarLinks) {
    for (const sub of link.subCalendars ?? []) {
      if (sub.enabled && sub.color && !seen.has(sub.color)) {
        seen.add(sub.color);
        legend.push({ swatch: sub.color, label: sub.summary });
      }
    }
  }
  return legend;
}

/** One row per enabled sub-calendar (keyed by its real id) — the toggleable
 *  per-calendar visibility list under "Linked calendars". Unlike the legend
 *  this keeps the id so a calendar can be hidden on the grid individually, and
 *  isn't deduped by colour. */
export type CalendarLegendGroup = {
  /** The linked Google account this group's calendars belong to. */
  account: string;
  calendars: { id: string; label: string; color: string | null }[];
};

/** Enabled sub-calendars grouped by the account they come from, so the Calendars
 *  panel can label/disambiguate calendars when several Google accounts are
 *  linked (two "Primary"s, same-named calendars, etc.). */
export function perCalendarLegend(data: LoaderData): CalendarLegendGroup[] {
  const groups: CalendarLegendGroup[] = [];
  for (const link of data.calendarLinks) {
    const calendars = (link.subCalendars ?? [])
      .filter((sub) => sub.enabled)
      .map((sub) => ({ id: sub.id, label: sub.primary ? "Primary" : sub.summary, color: sub.color }));
    if (calendars.length) {
      groups.push({ account: link.displayName || link.externalEmail || "Google", calendars });
    }
  }
  return groups;
}

/** Role buckets present across the pay period, with hours totalled — feeds the
 *  logged-time summary rail + filter chips. Mirrors the Timesheet grid's
 *  bucketing (seed from what's drawn, total the whole period into it). */
export function computeRoleBuckets(
  data: LoaderData,
  periodEntries: TimeEntryDTO[],
  drawnEntries: TimeEntryDTO[],
): { key: string; label: string; hours: number }[] {
  const buckets = new Map<string, { key: string; label: string; hours: number }>();
  const labelFor = (t: TimeEntryDTO) => {
    const known =
      t.assignmentType && t.roleRefId
        ? data.myRoles.find((r) => r.assignmentType === t.assignmentType && r.roleRefId === t.roleRefId)
        : undefined;
    return known?.label ?? (timeEntryRoleKey(t) === UNASSIGNED_ROLE_KEY ? "Unassigned" : "Other role");
  };
  for (const t of drawnEntries) {
    const key = timeEntryRoleKey(t);
    if (!buckets.has(key)) buckets.set(key, { key, label: labelFor(t), hours: 0 });
  }
  for (const t of periodEntries) {
    const key = timeEntryRoleKey(t);
    const existing = buckets.get(key);
    if (existing) existing.hours += t.hours;
    else buckets.set(key, { key, label: labelFor(t), hours: t.hours });
  }
  return [...buckets.values()];
}
