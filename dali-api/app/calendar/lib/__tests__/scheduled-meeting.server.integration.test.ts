import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/notify.server", () => ({ notify: vi.fn(async () => ({})) }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  createGoogleCalendarEvent: vi.fn(),
  patchGoogleCalendarEvent: vi.fn(),
  getGoogleEvent: vi.fn(),
  deleteGoogleCalendarEvent: vi.fn(),
}));
vi.mock("~/calendar/lib/meeting-shares.server", () => ({ syncMeetingShares: vi.fn(async () => {}) }));

import { prisma } from "~/lib/db.server";
import { cancelScheduledMeeting, updateScheduledMeeting } from "~/calendar/lib/scheduled-meeting.server";
import { expandOccurrences } from "~/calendar/lib/meeting-occurrences";
import { makeCalendarLink, makeMeeting, makeUser } from "~/lib/__tests__/integration-fixtures.calendar";
import { createGoogleCalendarEvent, patchGoogleCalendarEvent } from "~/calendar/lib/google-calendar.server";

const WEEK = 7 * 24 * 3_600_000;
// Wed 2026-09-09 10:00 EDT; no clock change in the six weeks after it.
const FIRST = new Date("2026-09-09T14:00:00Z");
const at = (weeks: number, base = FIRST) => new Date(base.getTime() + weeks * WEEK);
const ALL = { scope: { type: "UserList" as const, participantUserIds: [] as string[] }, title: "Weekly sync", durationMinutes: 60 };
const withGuest = (grace: { id: string }) => ({ ...ALL, scope: { type: "UserList" as const, participantUserIds: [grace.id] } });

beforeEach(() => vi.clearAllMocks());

async function seriesWithKeys(weeks: number[]) {
  const ada = await makeUser();
  const grace = await makeUser("Grace", "Hopper");
  const meeting = await makeMeeting(ada.id, { selectedAt: FIRST, recurrenceRule: "FREQ=WEEKLY;COUNT=6", participantUserIds: [grace.id] });
  for (const w of weeks) {
    await prisma.meetingAttendance.create({
      data: { scheduledMeetingId: meeting.id, userId: grace.id, occurrenceStart: at(w), present: w % 2 === 0, status: w % 2 === 0 ? "Here" : null },
    });
    await prisma.timeEntry.create({
      data: { userId: grace.id, source: "Meeting", scheduledMeetingId: meeting.id, occurrenceStart: at(w), date: at(w), hours: 1 },
    });
    await prisma.page.create({
      data: { workspaceType: "Lab", createdById: ada.id, title: `Note ${w}`, meetingNoteId: meeting.id, meetingOccurrenceStart: at(w) },
    });
  }
  return { ada, grace, meeting };
}

const keys = async (meetingId: string) => ({
  attendance: (await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meetingId, user: { firstName: "Grace" } }, orderBy: { occurrenceStart: "asc" } })).map((r) => r.occurrenceStart.getTime()),
  entries: (await prisma.timeEntry.findMany({ where: { scheduledMeetingId: meetingId }, orderBy: { occurrenceStart: "asc" } })).map((r) => r.occurrenceStart!.getTime()),
  pages: (await prisma.page.findMany({ where: { meetingNoteId: meetingId }, orderBy: { meetingOccurrenceStart: "asc" } })).map((r) => r.meetingOccurrenceStart!.getTime()),
});

describe("whole-series reschedule shifts occurrence keys", () => {
  it("moves a weekly series one week later without tripping the unique keys", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1, 2, 3]);
    const r = await updateScheduledMeeting(meeting.id, ada.id, { ...withGuest(grace), recurrenceRule: "FREQ=WEEKLY;COUNT=6", startTime: at(1).toISOString() });
    expect(r.ok).toBe(true);
    const expected = [1, 2, 3, 4].map((w) => at(w).getTime());
    expect(await keys(meeting.id)).toEqual({ attendance: expected, entries: expected, pages: expected });
  });

  it("moves keys earlier, and keeps who was present on the occurrence they belong to", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1, 2]);
    const earlier = new Date(FIRST.getTime() - 26 * 3_600_000);
    await updateScheduledMeeting(meeting.id, ada.id, { ...withGuest(grace), recurrenceRule: "FREQ=WEEKLY;COUNT=6", startTime: earlier.toISOString() });
    const shift = -26 * 3_600_000;
    const rows = await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id, userId: grace.id }, orderBy: { occurrenceStart: "asc" } });
    expect(rows.map((r) => [r.occurrenceStart.getTime(), r.present])).toEqual([0, 1, 2].map((w) => [at(w).getTime() + shift, w % 2 === 0]));
  });

  it("measures the move from the instance that was clicked", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1, 2]);
    // Week 2's instance dragged an hour later: every key shifts by that hour.
    const clicked = at(2);
    const r = await updateScheduledMeeting(meeting.id, ada.id, {
      ...withGuest(grace),
      recurrenceRule: "FREQ=WEEKLY;COUNT=6",
      startTime: new Date(clicked.getTime() + 3_600_000).toISOString(),
      occurrenceStart: clicked.toISOString(),
    });
    expect(r.ok).toBe(true);
    const expected = [0, 1, 2].map((w) => at(w).getTime() + 3_600_000);
    expect((await keys(meeting.id)).attendance).toEqual(expected);
  });

  it("leaves other meetings' keys alone", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1]);
    const other = await seriesWithKeys([0, 1]);
    await updateScheduledMeeting(meeting.id, ada.id, { ...withGuest(grace), recurrenceRule: "FREQ=WEEKLY;COUNT=6", startTime: at(1).toISOString() });
    expect(await keys(other.meeting.id)).toEqual({
      attendance: [0, 1].map((w) => at(w).getTime()),
      entries: [0, 1].map((w) => at(w).getTime()),
      pages: [0, 1].map((w) => at(w).getTime()),
    });
  });

  it("does not touch keys when the start time is unchanged", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1]);
    await updateScheduledMeeting(meeting.id, ada.id, { ...withGuest(grace), title: "Renamed", recurrenceRule: "FREQ=WEEKLY;COUNT=6", startTime: FIRST.toISOString() });
    expect((await keys(meeting.id)).attendance).toEqual([0, 1].map((w) => at(w).getTime()));
  });
});

describe("this and following split", () => {
  const split = (meetingId: string, actor: string, occ: Date, extra: object = {}) =>
    updateScheduledMeeting(meetingId, actor, { ...ALL, editScope: "following", occurrenceStart: occ.toISOString(), startTime: occ.toISOString(), ...extra });

  const allStarts = (rule: string | null, selectedAt: Date | null) =>
    expandOccurrences({ selectedAt, durationMinutes: 60, recurrenceRule: rule }, [], new Date("2026-01-01"), new Date("2027-12-31")).map((o) => o.originalStart.getTime());

  it("cuts a COUNT series: the old one ends before the split, the new one gets the remaining count", async () => {
    const { ada, meeting } = await seriesWithKeys([]);
    const r = await split(meeting.id, ada.id, at(2));
    if (!r.ok) throw new Error(r.error);
    const oldRow = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    const newRow = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: r.meeting.id } });
    expect(oldRow.recurrenceRule).toMatch(/^FREQ=WEEKLY;UNTIL=\d{8}T\d{6}Z$/);
    expect(oldRow.recurrenceRule).not.toContain("COUNT");
    expect(newRow.recurrenceRule).toBe("FREQ=WEEKLY;COUNT=4");
    expect(newRow.selectedAt).toEqual(at(2));
    expect(newRow.id).not.toBe(meeting.id);
    // Together they are exactly the original six occurrences: none lost, none doubled.
    const original = [0, 1, 2, 3, 4, 5].map((w) => at(w).getTime());
    expect([...allStarts(oldRow.recurrenceRule, oldRow.selectedAt), ...allStarts(newRow.recurrenceRule, newRow.selectedAt)]).toEqual(original);
  });

  it("keeps UNTIL on the new series and truncates the old one just before the split", async () => {
    const { ada, meeting } = await seriesWithKeys([]);
    const until = "20261101T000000Z";
    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { recurrenceRule: `FREQ=WEEKLY;UNTIL=${until}` } });
    const r = await split(meeting.id, ada.id, at(2));
    if (!r.ok) throw new Error(r.error);
    const oldRow = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    const newRow = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: r.meeting.id } });
    expect(newRow.recurrenceRule).toBe(`FREQ=WEEKLY;UNTIL=${until}`);
    const cut = new Date(at(2).getTime() - 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    expect(oldRow.recurrenceRule).toBe(`FREQ=WEEKLY;UNTIL=${cut}`);
    const oldStarts = allStarts(oldRow.recurrenceRule, oldRow.selectedAt);
    const newStarts = allStarts(newRow.recurrenceRule, newRow.selectedAt);
    expect(oldStarts).toEqual([0, 1].map((w) => at(w).getTime()));
    expect(newStarts[0]).toBe(at(2).getTime());
    expect(newStarts.at(-1)!).toBeLessThan(new Date("2026-11-01T00:00:00Z").getTime());
    expect(new Set([...oldStarts, ...newStarts]).size).toBe(oldStarts.length + newStarts.length);
  });

  it("an open-ended series stays open-ended on both sides", async () => {
    const { ada, meeting } = await seriesWithKeys([]);
    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { recurrenceRule: "FREQ=WEEKLY" } });
    const r = await split(meeting.id, ada.id, at(3));
    if (!r.ok) throw new Error(r.error);
    expect(r.meeting.recurrenceRule).toBe("FREQ=WEEKLY");
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).recurrenceRule).toMatch(/UNTIL=/);
  });

  it("hands the split occurrence's note and every later one to the new series, and leaves earlier notes behind", async () => {
    const { ada, meeting } = await seriesWithKeys([0, 1, 2, 3]);
    const r = await split(meeting.id, ada.id, at(2));
    if (!r.ok) throw new Error(r.error);
    const moved = await prisma.page.findMany({ where: { meetingNoteId: r.meeting.id }, orderBy: { meetingOccurrenceStart: "asc" } });
    expect(moved.map((p) => [p.title, p.meetingOccurrenceStart!.getTime()])).toEqual([
      ["Note 2", at(2).getTime()],
      ["Note 3", at(3).getTime()],
    ]);
    expect((await keys(meeting.id)).pages).toEqual([0, 1].map((w) => at(w).getTime()));
  });

  it("carries the edited title and the master's organizer to the new series", async () => {
    const { ada, meeting } = await seriesWithKeys([]);
    const r = await split(meeting.id, ada.id, at(1), { title: "Renamed from here" });
    if (!r.ok) throw new Error(r.error);
    expect(r.meeting).toMatchObject({ title: "Renamed from here", organizerId: ada.id });
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).title).toBe("Weekly sync");
  });
});

async function everyKeyed(meetingId: string, grace: { id: string }, ada: { id: string }, weeks: number[]) {
  for (const w of weeks) {
    await prisma.meetingRecording.create({
      data: { documentName: `doc:${meetingId}:${w}:body`, userId: ada.id, scheduledMeetingId: meetingId, occurrenceStart: at(w) },
    });
    await prisma.meetingReminderLog.create({
      data: { scheduledMeetingId: meetingId, occurrenceStart: at(w), userId: grace.id },
    });
    await prisma.notification.create({
      data: { recipientUserId: grace.id, title: "Record?", scheduledMeetingId: meetingId, occurrenceStart: at(w) },
    });
    await prisma.displayScanSession.create({
      data: { scheduledMeetingId: meetingId, occurrenceStart: at(w), expiresAt: new Date(at(w).getTime() + 3_600_000) },
    });
  }
}

const everyKeyFor = async (meetingId: string) => ({
  recordings: (await prisma.meetingRecording.findMany({ where: { scheduledMeetingId: meetingId }, orderBy: { occurrenceStart: "asc" } })).map((r) => r.occurrenceStart!.getTime()),
  reminders: (await prisma.meetingReminderLog.findMany({ where: { scheduledMeetingId: meetingId }, orderBy: { occurrenceStart: "asc" } })).map((r) => r.occurrenceStart.getTime()),
  notifications: (await prisma.notification.findMany({ where: { scheduledMeetingId: meetingId }, orderBy: { occurrenceStart: "asc" } })).map((r) => r.occurrenceStart!.getTime()),
  scans: (await prisma.displayScanSession.findMany({ where: { scheduledMeetingId: meetingId }, orderBy: { occurrenceStart: "asc" } })).map((r) => r.occurrenceStart.getTime()),
  exceptions: (await prisma.meetingException.findMany({ where: { scheduledMeetingId: meetingId }, orderBy: { originalStart: "asc" } })).map((r) => [r.originalStart.getTime(), r.cancelled]),
});

describe("whole-series reschedule re-keys everything keyed by occurrence", () => {
  it("moves exceptions, recordings, reminder logs, notifications and scan sessions with the series", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1, 2]);
    await everyKeyed(meeting.id, grace, ada, [0, 1, 2]);
    await prisma.meetingException.create({ data: { scheduledMeetingId: meeting.id, originalStart: at(1), cancelled: true } });
    await prisma.meetingException.create({ data: { scheduledMeetingId: meeting.id, originalStart: at(2), overrideStart: new Date(at(2).getTime() + 3_600_000) } });

    const r = await updateScheduledMeeting(meeting.id, ada.id, { ...withGuest(grace), recurrenceRule: "FREQ=WEEKLY;COUNT=6", startTime: at(1).toISOString() });
    expect(r.ok).toBe(true);

    const expected = [1, 2, 3].map((w) => at(w).getTime());
    expect(await everyKeyFor(meeting.id)).toEqual({
      recordings: expected,
      reminders: expected,
      notifications: expected,
      scans: expected,
      exceptions: [[at(2).getTime(), true], [at(3).getTime(), false]],
    });
  });
});

describe("an all-events edit opened from a later occurrence", () => {
  it("leaves the series start, the rule and every key alone when only the title changes", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1, 2, 3, 4, 5]);
    const r = await updateScheduledMeeting(meeting.id, ada.id, {
      ...withGuest(grace),
      title: "Renamed from week 5",
      recurrenceRule: "FREQ=WEEKLY;COUNT=6",
      startTime: at(5).toISOString(),
      occurrenceStart: at(5).toISOString(),
    });
    expect(r.ok).toBe(true);
    const row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.selectedAt).toEqual(FIRST);
    expect(row.recurrenceRule).toBe("FREQ=WEEKLY;COUNT=6");
    expect(row.title).toBe("Renamed from week 5");
    const all = [0, 1, 2, 3, 4, 5].map((w) => at(w).getTime());
    expect(await keys(meeting.id)).toEqual({ attendance: all, entries: all, pages: all });
  });

  it("keeps the first occurrence's date when the time moves, and moves every key by the same amount", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1, 4]);
    const r = await updateScheduledMeeting(meeting.id, ada.id, {
      ...withGuest(grace),
      recurrenceRule: "FREQ=WEEKLY;COUNT=6",
      startTime: new Date(at(4).getTime() + 30 * 60_000).toISOString(),
      occurrenceStart: at(4).toISOString(),
    });
    expect(r.ok).toBe(true);
    const row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.selectedAt).toEqual(new Date(FIRST.getTime() + 30 * 60_000));
    expect((await keys(meeting.id)).attendance).toEqual([0, 1, 4].map((w) => at(w).getTime() + 30 * 60_000));
  });

  it("leaves an occurrence that was already moved where it is when the form is saved untouched", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 3]);
    const shown = new Date(at(3).getTime() + 2 * 3_600_000);
    await prisma.meetingException.create({ data: { scheduledMeetingId: meeting.id, originalStart: at(3), overrideStart: shown } });
    await updateScheduledMeeting(meeting.id, ada.id, {
      ...withGuest(grace),
      recurrenceRule: "FREQ=WEEKLY;COUNT=6",
      startTime: shown.toISOString(),
      occurrenceStart: at(3).toISOString(),
    });
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).selectedAt).toEqual(FIRST);
    expect((await keys(meeting.id)).attendance).toEqual([0, 3].map((w) => at(w).getTime()));
  });
});

describe("editing the guest list of a series", () => {
  it("removes a guest from upcoming occurrences only, and keeps past rows and walk-ins' check-ins", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([]);
    const walkIn = await makeUser("Walk", "In");
    const past = new Date(Date.now() - 14 * 24 * 3_600_000);
    const future = new Date(Date.now() + 14 * 24 * 3_600_000);
    await prisma.meetingAttendance.createMany({
      data: [
        { scheduledMeetingId: meeting.id, userId: grace.id, occurrenceStart: past, present: true, status: "Here" },
        { scheduledMeetingId: meeting.id, userId: grace.id, occurrenceStart: future },
        { scheduledMeetingId: meeting.id, userId: walkIn.id, occurrenceStart: past, present: true, status: "Here" },
      ],
    });

    const r = await updateScheduledMeeting(meeting.id, ada.id, { ...ALL, recurrenceRule: "FREQ=WEEKLY;COUNT=6", startTime: FIRST.toISOString() });
    expect(r.ok).toBe(true);

    const rows = await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id }, orderBy: { occurrenceStart: "asc" } });
    expect(rows.map((x) => [x.userId, x.occurrenceStart.getTime(), x.present])).toEqual([
      [grace.id, past.getTime(), true],
      [walkIn.id, past.getTime(), true],
    ]);
  });

  it("puts an added guest on the next occurrence still ahead", async () => {
    const ada = await makeUser();
    const grace = await makeUser("Grace", "Hopper");
    const start = new Date(Date.now() - 20 * 24 * 3_600_000);
    const meeting = await makeMeeting(ada.id, { selectedAt: start, recurrenceRule: "FREQ=WEEKLY" });
    const r = await updateScheduledMeeting(meeting.id, ada.id, { ...withGuest(grace), recurrenceRule: "FREQ=WEEKLY", startTime: start.toISOString() });
    expect(r.ok).toBe(true);
    const rows = await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id, userId: grace.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.occurrenceStart.getTime()).toBeGreaterThan(Date.now());
    expect(rows[0]!.occurrenceStart.getTime()).toBeLessThan(Date.now() + 8 * 24 * 3_600_000);
  });
});

describe("this and following split moves what belongs after the cut", () => {
  const split = (meetingId: string, actor: string, occ: Date, extra: object = {}) =>
    updateScheduledMeeting(meetingId, actor, { ...ALL, editScope: "following", occurrenceStart: occ.toISOString(), startTime: occ.toISOString(), ...extra });

  it("moves attendance, hours, recordings, reminders, exceptions and scan sessions at and after the cut", async () => {
    const { ada, grace, meeting } = await seriesWithKeys([0, 1, 2, 3]);
    await everyKeyed(meeting.id, grace, ada, [0, 1, 2, 3]);
    await prisma.meetingException.create({ data: { scheduledMeetingId: meeting.id, originalStart: at(3), cancelled: true } });

    const r = await split(meeting.id, ada.id, at(2));
    if (!r.ok) throw new Error(r.error);

    const stay = [0, 1].map((w) => at(w).getTime());
    const go = [2, 3].map((w) => at(w).getTime());
    expect(await keys(meeting.id)).toEqual({ attendance: stay, entries: stay, pages: stay });
    expect(await keys(r.meeting.id)).toEqual({ attendance: go, entries: go, pages: go });
    expect(await everyKeyFor(meeting.id)).toEqual({ recordings: stay, reminders: stay, notifications: stay, scans: stay, exceptions: [] });
    expect(await everyKeyFor(r.meeting.id)).toEqual({ recordings: go, reminders: go, notifications: go, scans: go, exceptions: [[at(3).getTime(), true]] });
  });

  it("starts the new series at the new time and keys the moved rows to it", async () => {
    const { ada, meeting } = await seriesWithKeys([2, 3]);
    const later = new Date(at(2).getTime() + 3_600_000);
    const r = await split(meeting.id, ada.id, at(2), { startTime: later.toISOString() });
    if (!r.ok) throw new Error(r.error);

    const row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: r.meeting.id } });
    expect(row.selectedAt).toEqual(later);
    const pages = (await keys(r.meeting.id)).pages;
    expect(pages).toEqual([2, 3].map((w) => at(w).getTime() + 3_600_000));
    expect(pages[0]).toBe(row.selectedAt!.getTime());
  });

  it("carries the attendance mode and the record prompt opt-out", async () => {
    const { ada, meeting } = await seriesWithKeys([]);
    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { attendanceMode: "SelfCheckIn", recordPrompt: false } });
    const r = await split(meeting.id, ada.id, at(2));
    if (!r.ok) throw new Error(r.error);
    const row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: r.meeting.id } });
    expect(row).toMatchObject({ attendanceMode: "SelfCheckIn", recordPrompt: false });
  });

  it("edits a one-off as a whole instead of turning it into a weekly series", async () => {
    const ada = await makeUser();
    const meeting = await makeMeeting(ada.id, { selectedAt: FIRST, recurrenceRule: null });
    const r = await split(meeting.id, ada.id, FIRST, { title: "Retitled" });
    if (!r.ok) throw new Error(r.error);
    expect(r.meeting.id).toBe(meeting.id);
    const row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row).toMatchObject({ title: "Retitled", recurrenceRule: null });
    expect(await prisma.scheduledMeeting.count()).toBe(1);
  });
});

describe("cancelling a one-off from the composer", () => {
  it("cancels the meeting even when the occurrence key matches nothing because it was dragged", async () => {
    const ada = await makeUser();
    const meeting = await makeMeeting(ada.id, { selectedAt: FIRST, recurrenceRule: null });
    const res = await cancelScheduledMeeting(meeting.id, ada.id, { scope: "this", occurrenceStart: new Date(FIRST.getTime() + 4 * 3_600_000).toISOString() });
    expect(res).toEqual({ ok: true, alreadyCancelled: false });
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).status).toBe("Cancelled");
    expect(await prisma.meetingException.count()).toBe(0);
  });
});

describe("a whole-series time change cuts a continuation at the first future occurrence", () => {
  const RULE = "FREQ=WEEKLY";
  const nowAt = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ["Date"] });
  const seed = async (opts: { google?: boolean } = {}) => {
    const ada = await makeUser();
    const grace = await makeUser("Grace", "Hopper");
    const link = opts.google ? await makeCalendarLink(ada.id) : null;
    const meeting = await makeMeeting(ada.id, {
      selectedAt: FIRST,
      recurrenceRule: RULE,
      participantUserIds: [grace.id],
      ...(link ? { externalEventId: "evt1", iCalUID: "evt1@google.com", googleEventOrigin: "Created", organizerCalendarLinkId: link.id } : {}),
    });
    for (const w of [0, 1, 2, 3]) {
      await prisma.meetingAttendance.create({ data: { scheduledMeetingId: meeting.id, userId: grace.id, occurrenceStart: at(w), present: w < 2, status: w < 2 ? "Here" : null } });
      await prisma.timeEntry.create({ data: { userId: grace.id, source: "Meeting", scheduledMeetingId: meeting.id, occurrenceStart: at(w), date: at(w), hours: 1 } });
      await prisma.page.create({ data: { workspaceType: "Lab", createdById: ada.id, title: `Note ${w}`, meetingNoteId: meeting.id, meetingOccurrenceStart: at(w) } });
    }
    return { ada, grace, meeting };
  };
  const later = (grace: { id: string }) => ({ ...withGuest(grace), recurrenceRule: RULE, startTime: new Date(FIRST.getTime() + 3_600_000).toISOString() });

  it("keeps past keys on the old row at their old time and moves the rest, shifted, to the continuation", async () => {
    nowAt("2026-09-23T12:00:00Z");
    const { ada, grace, meeting } = await seed();

    const res = await updateScheduledMeeting(meeting.id, ada.id, later(grace));
    vi.useRealTimers();

    expect(res.ok).toBe(true);
    const next = await prisma.scheduledMeeting.findFirstOrThrow({ where: { continuesFromId: meeting.id } });
    expect(res.ok && res.meeting.id).toBe(next.id);
    const parent = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(parent.recurrenceRule).toBe("FREQ=WEEKLY;UNTIL=20260923T135959Z");
    expect(parent.selectedAt).toEqual(FIRST);
    expect(next).toMatchObject({ selectedAt: new Date(at(2).getTime() + 3_600_000), recurrenceRule: RULE, organizerId: ada.id, status: "Confirmed" });
    expect(await keys(meeting.id)).toEqual({ attendance: [at(0).getTime(), at(1).getTime()], entries: [at(0).getTime(), at(1).getTime()], pages: [at(0).getTime(), at(1).getTime()] });
    const shifted = [2, 3].map((w) => at(w).getTime() + 3_600_000);
    expect(await keys(next.id)).toEqual({ attendance: shifted, entries: shifted, pages: shifted });
  });

  it("gives the continuation the same notebook, roster and scope without sending an invite", async () => {
    nowAt("2026-09-23T12:00:00Z");
    const { ada, grace, meeting } = await seed();
    await updateScheduledMeeting(meeting.id, ada.id, later(grace));
    vi.useRealTimers();
    const next = await prisma.scheduledMeeting.findFirstOrThrow({ where: { continuesFromId: meeting.id } });
    expect(next).toMatchObject({ participantUserIds: [grace.id], scopeType: "UserList", notebookId: meeting.notebookId });
    expect(await prisma.notification.count()).toBe(0);
  });

  it("edits in place when the series has not started yet", async () => {
    nowAt("2026-09-01T12:00:00Z");
    const { ada, grace, meeting } = await seed();
    await updateScheduledMeeting(meeting.id, ada.id, later(grace));
    vi.useRealTimers();
    expect(await prisma.scheduledMeeting.count({ where: { continuesFromId: meeting.id } })).toBe(0);
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).selectedAt).toEqual(new Date(FIRST.getTime() + 3_600_000));
  });

  it("changes only the title in place, with no cut", async () => {
    nowAt("2026-09-23T12:00:00Z");
    const { ada, grace, meeting } = await seed();
    await updateScheduledMeeting(meeting.id, ada.id, { ...withGuest(grace), title: "Renamed", recurrenceRule: RULE, startTime: FIRST.toISOString() });
    vi.useRealTimers();
    expect(await prisma.scheduledMeeting.count({ where: { continuesFromId: meeting.id } })).toBe(0);
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).title).toBe("Renamed");
  });

  it("splits the Google series the same way: truncates the master, inserts the continuation with the continuation markers", async () => {
    nowAt("2026-09-23T12:00:00Z");
    vi.mocked(createGoogleCalendarEvent).mockResolvedValue({ eventId: "evt2", iCalUID: "evt2@google.com", htmlLink: null, meetUrl: null });
    vi.mocked(patchGoogleCalendarEvent).mockResolvedValue(undefined);
    const { ada, grace, meeting } = await seed({ google: true });

    await updateScheduledMeeting(meeting.id, ada.id, later(grace));
    vi.useRealTimers();

    expect(vi.mocked(patchGoogleCalendarEvent).mock.calls[0]![0]).toMatchObject({ eventId: "evt1", recurrenceRule: "FREQ=WEEKLY;UNTIL=20260923T135959Z" });
    expect(vi.mocked(createGoogleCalendarEvent).mock.calls[0]![0]).toMatchObject({
      recurrenceRule: RULE,
      startIso: new Date(at(2).getTime() + 3_600_000).toISOString(),
      privateProperties: { daliContinuesFrom: "evt1", daliCut: at(2).toISOString() },
    });
    const next = await prisma.scheduledMeeting.findFirstOrThrow({ where: { continuesFromId: meeting.id } });
    expect(next).toMatchObject({ externalEventId: "evt2", iCalUID: "evt2@google.com", googleEventOrigin: "Created" });
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).externalEventId).toBe("evt1");
  });

  it("changes nothing when Google refuses, and puts the master's rule back if the insert fails", async () => {
    nowAt("2026-09-23T12:00:00Z");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(patchGoogleCalendarEvent).mockResolvedValue(undefined);
    vi.mocked(createGoogleCalendarEvent).mockRejectedValue(new Error("boom"));
    const { ada, grace, meeting } = await seed({ google: true });

    const res = await updateScheduledMeeting(meeting.id, ada.id, later(grace));
    vi.useRealTimers();

    expect(res).toMatchObject({ ok: false, status: 502 });
    expect(vi.mocked(patchGoogleCalendarEvent).mock.calls.at(-1)![0]).toMatchObject({ eventId: "evt1", recurrenceRule: RULE });
    expect(await prisma.scheduledMeeting.count({ where: { continuesFromId: meeting.id } })).toBe(0);
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).recurrenceRule).toBe(RULE);
  });
});

describe("optional guests and can't make it requests on edits and cancels", () => {
  async function setup() {
    const ada = await makeUser();
    const grace = await makeUser("Grace", "Hopper");
    const alan = await makeUser("Alan", "Turing");
    const meeting = await makeMeeting(ada.id, {
      selectedAt: FIRST,
      recurrenceRule: "FREQ=WEEKLY;COUNT=6",
      participantUserIds: [grace.id, alan.id],
      optionalUserIds: [grace.id, alan.id],
    });
    const ask = (userId: string, week: number) =>
      prisma.meetingExcuseRequest.create({
        data: { scheduledMeetingId: meeting.id, occurrenceStart: at(week), userId, reason: "Away" },
      });
    const state = async (id: string) => (await prisma.meetingExcuseRequest.findUniqueOrThrow({ where: { id } })).state;
    return { ada, grace, alan, meeting, ask, state };
  }

  it("removing a guest drops them from Optional and withdraws only their pending requests", async () => {
    const { ada, grace, alan, meeting, ask, state } = await setup();
    const graces = await ask(grace.id, 2);
    const alans = await ask(alan.id, 2);

    const r = await updateScheduledMeeting(meeting.id, ada.id, {
      ...withGuest(grace),
      recurrenceRule: "FREQ=WEEKLY;COUNT=6",
      startTime: FIRST.toISOString(),
    });

    expect(r.ok).toBe(true);
    const row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.optionalUserIds).toEqual([grace.id]);
    expect(await state(alans.id)).toBe("Withdrawn");
    expect(await state(graces.id)).toBe("Pending");
  });

  it("cancelling one sitting withdraws the requests on it and leaves the others", async () => {
    const { ada, grace, meeting, ask, state } = await setup();
    const week2 = await ask(grace.id, 2);
    const week3 = await ask(grace.id, 3);

    await cancelScheduledMeeting(meeting.id, ada.id, { scope: "this", occurrenceStart: at(2).toISOString() });

    expect(await state(week2.id)).toBe("Withdrawn");
    expect(await state(week3.id)).toBe("Pending");
  });
});
