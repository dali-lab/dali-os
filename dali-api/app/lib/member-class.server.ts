// Server orchestration for "Classes this term": turning a member's class into
// either real recurring Google Calendar events (storage="Google") or a stored
// row rendered as a DALI-only layer (storage="Local"), and tearing those down
// on remove (edits patch the existing events). The schedule math lives in the client-safe class-schedule.ts;
// this module owns the prisma writes and the Google CRUD.

import { publishNotificationChange } from "~/lib/notify-stream.server";
import { markCalendarChanged } from "~/calendar/lib/external-cache.server";
import { prisma } from "~/lib/db.server";
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  patchGoogleCalendarEvent,
  getOrCreateNamedCalendar,
  listCalendarsForLink,
  subscribeCalendarForLink,
} from "~/calendar/lib/google-calendar.server";
import { classRRule, DARTMOUTH_TZ, firstOccurrenceRange, resolveClassMeetings } from "~/calendar/lib/class-schedule";
import { getPeriod, type PeriodMeeting } from "~/calendar/lib/dartmouth-periods";
import { parseSessions, sessionsToMeetings, type OfferingLevel, type OfferingSession } from "~/calendar/lib/offering";
import { computePendingChange, type ClassPendingChange } from "~/lib/class-pending-change.server";
import {
  parseDestination as parseDestinationValue,
  formatCourseLocation,
  xHourEventTitle,
  type ClassDestination,
} from "~/calendar/lib/class-format";
import type { CalendarLinkDTO, ClassDestinationDTO, ClassMeetingDTO, MemberClassDTO } from "~/calendar/lib/types";

const DEDICATED_CALENDAR_NAME = "Classes";

export class MemberClassError extends Error {}

export type { ClassDestination };

/** Parse the add-form's destination value, throwing on anything unrecognized. */
export function parseDestination(raw: string): ClassDestination {
  const d = parseDestinationValue(raw);
  if (!d) throw new MemberClassError("Unrecognized class destination");
  return d;
}

type ClassWrite = {
  userId: string;
  termId: string;
  title: string;
  location: string | null;
  periodCode: string | null;
  includeXHour: boolean;
  /** Required when periodCode is null (a custom day/time class). */
  customMeetings?: PeriodMeeting[];
  destination: ClassDestination;
  // Provenance when autofilled from the Dartmouth timetable; all null for a
  // manually-entered class. Denormalized onto the row (no FK into the cache).
  offeringCrn?: string | null;
  subject?: string | null;
  courseNumber?: string | null;
  section?: string | null;
};

/** The section-reference columns, shared by create and update writes. */
function sectionRef(input: ClassWrite) {
  return {
    offeringCrn: input.offeringCrn ?? null,
    subject: input.subject ?? null,
    courseNumber: input.courseNumber ?? null,
    section: input.section ?? null,
  };
}

async function offeringMeetings(input: ClassWrite): Promise<PeriodMeeting[]> {
  if (!input.offeringCrn || input.customMeetings?.length) return [];
  const offering = await prisma.courseOffering.findUnique({
    where: { termId_crn: { termId: input.termId, crn: input.offeringCrn } },
    select: { periodCode: true, sessions: true },
  });
  if (!offering) return [];
  if (input.periodCode && input.periodCode !== offering.periodCode) return [];
  return sessionsToMeetings(parseSessions(offering.sessions), input.includeXHour);
}

async function meetingsFor(input: ClassWrite): Promise<PeriodMeeting[]> {
  const fromSections = await offeringMeetings(input);
  const meetings =
    fromSections.length > 0
      ? fromSections
      : input.periodCode
        ? resolveClassMeetings({ periodCode: input.periodCode, includeXHour: input.includeXHour })
        : resolveClassMeetings({ custom: input.customMeetings ?? [] });
  if (meetings.length === 0) throw new MemberClassError("This class has no meeting times.");
  return meetings;
}

async function resolvePrimaryCalendarId(linkId: string): Promise<string> {
  try {
    const list = await listCalendarsForLink(linkId);
    return list.find((c) => c.primary)?.id ?? "primary";
  } catch {
    return "primary";
  }
}

// A class written to Google only appears in DALI if its calendar is in the
// link's subCalendarIds (fetchBusyEvents pulls only those; an empty set means
// primary-only). So make the target calendar visible: subscribe it, then add it
// to subCalendarIds — seeding the real primary first when the set was empty, so
// making it explicit doesn't hide the calendar the member already sees.
async function ensureCalendarVisible(linkId: string, calendarId: string): Promise<void> {
  try {
    await subscribeCalendarForLink(linkId, calendarId);
  } catch {
    /* already subscribed / owned — subscribe is best-effort */
  }
  const link = await prisma.userCalendarLink.findUnique({
    where: { id: linkId },
    select: { subCalendarIds: true },
  });
  if (!link) return;
  const set = new Set(link.subCalendarIds);
  if (set.has(calendarId)) return;
  if (set.size === 0) set.add(await resolvePrimaryCalendarId(linkId));
  set.add(calendarId);
  await prisma.userCalendarLink.update({
    where: { id: linkId },
    data: { subCalendarIds: Array.from(set) },
  });
}

async function loadTerm(termId: string) {
  const term = await prisma.term.findUnique({ where: { id: termId }, select: { startDate: true, endDate: true } });
  if (!term) throw new MemberClassError("Term not found");
  return term;
}

type StorageCols = { storage: string; linkId: string | null; calendarId: string | null; googleEventIds: string[] };
type StoredClass = StorageCols & { meetings: unknown };

async function resolveTarget(input: ClassWrite): Promise<{ linkId: string; calendarId: string } | null> {
  const dest = input.destination;
  if (dest.kind === "local") return null;
  const link = await prisma.userCalendarLink.findFirst({
    where: { id: dest.linkId, userId: input.userId, provider: "Google" },
    select: { id: true },
  });
  if (!link) throw new MemberClassError("That calendar isn't connected to your account.");
  const calendarId =
    dest.kind === "google-dedicated"
      ? await getOrCreateNamedCalendar(dest.linkId, DEDICATED_CALENDAR_NAME)
      : dest.kind === "google-primary"
        ? await resolvePrimaryCalendarId(dest.linkId)
        : dest.calendarId;
  await ensureCalendarVisible(dest.linkId, calendarId);
  return { linkId: dest.linkId, calendarId };
}

type EventNaming = { title: string; subject?: string | null; courseNumber?: string | null; location: string | null };

function eventFields(input: EventNaming, m: PeriodMeeting, term: { startDate: Date; endDate: Date }) {
  const { startIso, endIso } = firstOccurrenceRange(m, m.startDate ? new Date(m.startDate) : term.startDate);
  const xhour = m.kind === "xhour";
  return {
    summary: xhour ? xHourEventTitle(input) : input.title,
    description: xhour ? input.title : undefined,
    location: m.location ?? input.location ?? undefined,
    startIso,
    endIso,
    recurrenceRule: classRRule(m, m.endDate ? new Date(m.endDate) : term.endDate),
    timeZone: DARTMOUTH_TZ,
  };
}

async function createEvent(
  target: { linkId: string; calendarId: string },
  input: EventNaming,
  m: PeriodMeeting,
  term: { startDate: Date; endDate: Date },
): Promise<string> {
  const { eventId } = await createGoogleCalendarEvent({ ...target, ...eventFields(input, m, term), attendees: [] });
  return eventId;
}

async function deleteEvents(row: StorageCols, eventIds: string[]): Promise<void> {
  if (row.storage !== "Google" || !row.linkId) return;
  for (const eventId of eventIds) {
    // A failed delete leaves an orphan event but must not block the member.
    try {
      await deleteGoogleCalendarEvent({ linkId: row.linkId, calendarId: row.calendarId ?? undefined, eventId });
    } catch {
      /* orphaned Google event is preferable to a stuck row */
    }
  }
}

async function writeToDestination(
  input: ClassWrite,
  meetings: PeriodMeeting[],
  term: { startDate: Date; endDate: Date },
  existing: StoredClass | null,
): Promise<StorageCols> {
  const target = await resolveTarget(input);
  const sameCalendar =
    target && existing?.storage === "Google" && existing.linkId === target.linkId && existing.calendarId === target.calendarId;
  if (!target || !sameCalendar) {
    if (existing) await deleteEvents(existing, existing.googleEventIds);
    if (!target) return { storage: "Local", linkId: null, calendarId: null, googleEventIds: [] };
    const googleEventIds: string[] = [];
    for (const m of meetings) googleEventIds.push(await createEvent(target, input, m, term));
    return { storage: "Google", linkId: target.linkId, calendarId: target.calendarId, googleEventIds };
  }

  const oldMeetings = (existing.meetings as PeriodMeeting[] | null) ?? [];
  const unused = existing.googleEventIds.map((id, i) => ({ id, kind: oldMeetings[i]?.kind }));
  const googleEventIds: string[] = [];
  for (const m of meetings) {
    const match = unused.findIndex((e) => e.kind === m.kind);
    const reuse = match >= 0 ? unused.splice(match, 1)[0].id : null;
    if (reuse) {
      try {
        await patchGoogleCalendarEvent({ ...target, eventId: reuse, ...eventFields(input, m, term), location: m.location ?? input.location ?? null });
        googleEventIds.push(reuse);
        continue;
      } catch (err) {
        if (!/\((404|410)\)/.test(String(err))) throw err;
      }
    }
    googleEventIds.push(await createEvent(target, input, m, term));
  }
  await deleteEvents(existing, unused.map((e) => e.id));
  return { storage: "Google", linkId: target.linkId, calendarId: target.calendarId, googleEventIds };
}

async function markClassNotificationsRead(
  userId: string,
  where: { eventType: "class.schedule_changed"; memberClassId: string } | { eventType: "class.add_reminder"; termId: string },
): Promise<void> {
  const { count } = await prisma.notification.updateMany({
    where: { recipientUserId: userId, readAt: null, ...where },
    data: { readAt: new Date() },
  });
  if (count > 0) publishNotificationChange([userId]);
}

export async function optOutOfClassTerm(userId: string, termId: string, optedOut: boolean): Promise<{ code: string }> {
  const term = await prisma.term.findUnique({ where: { id: termId }, select: { code: true } });
  if (!term) throw new MemberClassError("Term not found");
  if (optedOut) {
    await prisma.memberClassTermOptOut.upsert({
      where: { userId_termId: { userId, termId } },
      create: { userId, termId },
      update: {},
    });
    await markClassNotificationsRead(userId, { eventType: "class.add_reminder", termId });
  } else {
    await prisma.memberClassTermOptOut.deleteMany({ where: { userId, termId } });
  }
  return term;
}

export async function createClass(input: ClassWrite): Promise<string> {
  const meetings = await meetingsFor(input);
  const term = await loadTerm(input.termId);
  const mat = await writeToDestination(input, meetings, term, null);
  const created = await prisma.memberClass.create({
    data: {
      userId: input.userId,
      termId: input.termId,
      title: input.title,
      periodCode: input.periodCode,
      meetings: meetings as unknown as object,
      location: input.location,
      ...sectionRef(input),
      ...mat,
    },
  });
  await markClassNotificationsRead(input.userId, { eventType: "class.add_reminder", termId: input.termId });
  await markCalendarChanged(input.userId);
  return created.id;
}

/** Leaving `includeXHour` out keeps the class's current X-hour choice. */
export async function updateClass(
  classId: string,
  write: Omit<ClassWrite, "includeXHour"> & { includeXHour?: boolean },
): Promise<void> {
  const row = await prisma.memberClass.findFirst({ where: { id: classId, userId: write.userId } });
  if (!row) throw new MemberClassError("Class not found");
  const input: ClassWrite = {
    ...write,
    includeXHour: write.includeXHour ?? ((row.meetings as PeriodMeeting[] | null) ?? []).some((m) => m.kind === "xhour"),
  };
  const meetings = await meetingsFor(input);
  const term = await loadTerm(input.termId);
  const mat = await writeToDestination(input, meetings, term, row);
  await prisma.memberClass.update({
    where: { id: classId },
    data: {
      title: input.title,
      periodCode: input.periodCode,
      meetings: meetings as unknown as object,
      location: input.location,
      ...sectionRef(input),
      ...mat,
    },
  });
  await markCalendarChanged(input.userId);
}

export async function removeClass(userId: string, classId: string): Promise<void> {
  const row = await prisma.memberClass.findFirst({ where: { id: classId, userId } });
  if (!row) throw new MemberClassError("Class not found");
  await deleteEvents(row, row.googleEventIds);
  await prisma.memberClass.delete({ where: { id: classId } });
  await markCalendarChanged(userId);
}

/** The x-hour a class can have: the section's own x-hour from the timetable,
 *  else its period's x-hour. Empty for a custom class. */
export function availableXHour(
  row: { periodCode: string | null },
  offeringSessions: OfferingSession[] | null,
): PeriodMeeting[] {
  const fromSections = offeringSessions ? sessionsToMeetings(offeringSessions, true).filter((m) => m.kind === "xhour") : [];
  if (fromSections.length > 0) return fromSections;
  const x = row.periodCode ? getPeriod(row.periodCode)?.xhour : null;
  return x ? [x] : [];
}

export async function setClassXHour(userId: string, classId: string, on: boolean): Promise<void> {
  const row = await prisma.memberClass.findFirst({ where: { id: classId, userId } });
  if (!row) throw new MemberClassError("Class not found");
  const meetings = (row.meetings as unknown as PeriodMeeting[]) ?? [];
  if (meetings.some((m) => m.kind === "xhour") === on) return;

  let nextMeetings: PeriodMeeting[];
  let nextIds: string[];
  if (on) {
    const offering = row.offeringCrn
      ? await prisma.courseOffering.findUnique({
          where: { termId_crn: { termId: row.termId, crn: row.offeringCrn } },
          select: { sessions: true },
        })
      : null;
    const added = availableXHour(row, offering ? parseSessions(offering.sessions) : null);
    if (added.length === 0) throw new MemberClassError("This class has no X-hour.");
    const created: string[] = [];
    if (row.storage === "Google" && row.linkId) {
      const term = await loadTerm(row.termId);
      const target = { linkId: row.linkId, calendarId: row.calendarId ?? "primary" };
      for (const m of added) created.push(await createEvent(target, row, m, term));
    }
    nextMeetings = [...meetings, ...added];
    nextIds = [...row.googleEventIds, ...created];
  } else {
    const drop = meetings.map((m, i) => (m.kind === "xhour" ? i : -1)).filter((i) => i >= 0);
    await deleteEvents(row, drop.map((i) => row.googleEventIds[i]).filter(Boolean));
    nextMeetings = meetings.filter((_, i) => !drop.includes(i));
    nextIds = row.googleEventIds.filter((_, i) => !drop.includes(i));
  }
  await prisma.memberClass.update({
    where: { id: classId },
    data: { meetings: nextMeetings as unknown as object, googleEventIds: nextIds },
  });
  await markCalendarChanged(userId);
}

// Re-pull a timetable-sourced class's current period + location from the synced
// CourseOffering cache and re-apply them (title/destination kept). Backs the
// per-class "refresh" button and the one-click "apply" on a change alert.
export async function refreshClass(userId: string, classId: string): Promise<void> {
  const row = await prisma.memberClass.findFirst({ where: { id: classId, userId } });
  if (!row) throw new MemberClassError("Class not found");
  if (!row.offeringCrn) throw new MemberClassError("This class wasn't added from the timetable.");

  const offering = await prisma.courseOffering.findUnique({
    where: { termId_crn: { termId: row.termId, crn: row.offeringCrn } },
  });
  if (!offering) throw new MemberClassError("This section is no longer in the timetable.");

  const meetings = (row.meetings as unknown as PeriodMeeting[]) ?? [];
  const includeXHour = meetings.some((m) => m.kind === "xhour");
  // Reconstruct the destination from the stored pointers; google-calendar with the
  // saved calendarId re-creates events on the same calendar (dedicated/primary alike).
  const destination: ClassDestination =
    row.storage === "Google" && row.linkId
      ? { kind: "google-calendar", linkId: row.linkId, calendarId: row.calendarId ?? "primary" }
      : { kind: "local" };

  const hasSessions = parseSessions(offering.sessions).length > 0;
  const freshPeriod = offering.periodCode && getPeriod(offering.periodCode) ? offering.periodCode : null;
  const keepCustom = !hasSessions && !freshPeriod && !row.periodCode ? meetings : undefined;

  await updateClass(classId, {
    userId,
    termId: row.termId,
    title: row.title,
    location: formatCourseLocation({ building: offering.building, room: offering.room }) || null,
    periodCode: hasSessions ? freshPeriod : (freshPeriod ?? row.periodCode),
    includeXHour,
    customMeetings: keepCustom,
    destination,
    offeringCrn: row.offeringCrn,
    subject: offering.subject,
    courseNumber: offering.number,
    section: offering.section,
  });
  await prisma.memberClass.update({ where: { id: classId }, data: { keptOfferingFingerprint: null } });
  await markClassNotificationsRead(userId, { eventType: "class.schedule_changed", memberClassId: classId });
}

export async function keepClassVersion(userId: string, classId: string): Promise<void> {
  const row = await prisma.memberClass.findFirst({ where: { id: classId, userId } });
  if (!row) throw new MemberClassError("Class not found");
  if (!row.offeringCrn) throw new MemberClassError("This class wasn't added from the timetable.");
  const offering = await prisma.courseOffering.findUnique({
    where: { termId_crn: { termId: row.termId, crn: row.offeringCrn } },
    select: { sessions: true },
  });
  if (!offering) throw new MemberClassError("This section is no longer in the timetable.");
  const { pendingChange, kept } = computePendingChange(row, parseSessions(offering.sessions));
  if (!pendingChange && !kept) throw new MemberClassError("This class already matches the timetable.");
  if (!pendingChange) return;
  await prisma.memberClass.update({
    where: { id: classId },
    data: { keptOfferingFingerprint: pendingChange.offeringFingerprint },
  });
  await markClassNotificationsRead(userId, { eventType: "class.schedule_changed", memberClassId: classId });
}

export type ClassOfferingState = ClassPendingChange & {
  xHour: ClassMeetingDTO | null;
  level: OfferingLevel | null;
  sectionType: string | null;
  sectionDates: { startDate: string; endDate: string } | null;
};

const nyDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: DARTMOUTH_TZ });
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

export function sectionDatesIfDifferent(
  offering: { startDate: Date | null; endDate: Date | null },
  term: { startDate: Date; endDate: Date },
): { startDate: string; endDate: string } | null {
  if (!offering.startDate || !offering.endDate) return null;
  const start = nyDay(offering.startDate);
  const end = nyDay(offering.endDate);
  if (start === utcDay(term.startDate) && end === utcDay(term.endDate)) return null;
  return { startDate: start, endDate: end };
}

export async function loadPendingChanges(
  rows: { id: string; termId: string; periodCode: string | null; offeringCrn: string | null; meetings: unknown; keptOfferingFingerprint: string | null }[],
): Promise<Map<string, ClassOfferingState>> {
  const withOffering = rows.filter((r) => r.offeringCrn);
  const out = new Map<string, ClassOfferingState>();
  if (withOffering.length === 0) return out;
  const offerings = await prisma.courseOffering.findMany({
    where: { OR: withOffering.map((r) => ({ termId: r.termId, crn: r.offeringCrn as string })) },
    select: {
      termId: true,
      crn: true,
      sessions: true,
      level: true,
      sectionType: true,
      startDate: true,
      endDate: true,
      term: { select: { startDate: true, endDate: true } },
    },
  });
  const byKey = new Map(offerings.map((o) => [`${o.termId}:${o.crn}`, o]));
  for (const r of withOffering) {
    const o = byKey.get(`${r.termId}:${r.offeringCrn}`);
    if (!o) continue;
    const sessions = parseSessions(o.sessions);
    out.set(r.id, {
      ...computePendingChange(r, sessions),
      xHour: availableXHour(r, sessions)[0] ?? null,
      level: o.level === "Undergrad" || o.level === "Grad" ? o.level : null,
      sectionType: o.sectionType,
      sectionDates: o.term ? sectionDatesIfDifferent(o, o.term) : null,
    });
  }
  return out;
}

// ── DTO + destination builders (used by the calendar loader) ─────────────────

function calendarLabel(row: { storage: string; linkId: string | null; calendarId: string | null }, links: CalendarLinkDTO[]): string {
  if (row.storage === "Local") return "In DALI only";
  const link = links.find((l) => l.id === row.linkId);
  const account = link?.displayName || link?.externalEmail || "Google";
  if (!row.calendarId || row.calendarId === "primary") return `${account} · Primary`;
  const sub = link?.subCalendars?.find((s) => s.id === row.calendarId);
  return `${account} · ${sub?.summary ?? DEDICATED_CALENDAR_NAME}`;
}

export function toMemberClassDTO(
  row: {
    id: string;
    title: string;
    periodCode: string | null;
    meetings: unknown;
    location: string | null;
    storage: string;
    linkId: string | null;
    calendarId: string | null;
    termId: string;
    offeringCrn: string | null;
    subject: string | null;
    courseNumber: string | null;
    section: string | null;
  },
  links: CalendarLinkDTO[],
  change?: ClassOfferingState,
): MemberClassDTO {
  const meetings = (row.meetings as ClassMeetingDTO[]) ?? [];
  return {
    id: row.id,
    title: row.title,
    periodCode: row.periodCode,
    meetings,
    location: row.location,
    storage: row.storage === "Google" ? "Google" : "Local",
    linkId: row.linkId,
    calendarId: row.calendarId,
    destinationLabel: calendarLabel(row, links),
    termId: row.termId,
    offeringCrn: row.offeringCrn,
    subject: row.subject,
    courseNumber: row.courseNumber,
    section: row.section,
    pendingChange: change?.pendingChange ?? null,
    kept: change?.kept ?? false,
    xHour: meetings.find((m) => m.kind === "xhour") ?? change?.xHour ?? availableXHour(row, null)[0] ?? null,
    level: change?.level ?? null,
    sectionType: change?.sectionType ?? null,
    sectionDates: change?.sectionDates ?? null,
  };
}

/** The destinations the add-class form offers: each connected Google account
 *  (a dedicated Classes calendar, and either the account's sub-calendars or
 *  its primary as a fallback). No local-only option — classes must sync to
 *  Google so they appear in a real calendar. */
export function buildClassDestinations(links: CalendarLinkDTO[]): ClassDestinationDTO[] {
  const out: ClassDestinationDTO[] = [];
  for (const link of links) {
    if (link.provider !== "Google") continue;
    const account = link.displayName || link.externalEmail || "Google";
    out.push({ kind: "google-dedicated", linkId: link.id, label: `${account} · Classes calendar` });
    if (link.subCalendars && link.subCalendars.length > 0) {
      for (const sub of link.subCalendars) {
        out.push({
          kind: "google-calendar",
          linkId: link.id,
          calendarId: sub.id,
          label: `${account} · ${sub.primary ? "Primary" : sub.summary}`,
        });
      }
    } else {
      out.push({ kind: "google-primary", linkId: link.id, label: `${account} · Primary` });
    }
  }
  return out;
}
