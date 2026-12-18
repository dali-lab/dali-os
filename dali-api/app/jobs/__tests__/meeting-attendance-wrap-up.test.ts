import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/due-meetings.server", () => ({ listMeetingsWithOccurrenceIn: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";
import { nextMorning, runMeetingAttendanceWrapUp } from "~/jobs/meeting-attendance-wrap-up.server";
import { fakeAttendanceDb } from "./meeting-attendance-fakes";

const mockNotify = vi.mocked(notify);
const mockList = vi.mocked(listMeetingsWithOccurrenceIn);

// Thu Dec 17 2026, 3:00 to 4:00 PM Eastern.
const START = new Date("2026-12-17T20:00:00Z");
const END = new Date("2026-12-17T21:00:00Z");
const MORNING = new Date("2026-12-18T14:00:00Z");

function meeting(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    title: "Design sync",
    organizerId: "org",
    participantUserIds: ["riley", "eli", "mia", "ava", "opt"],
    optionalUserIds: ["opt"],
    selectedAt: START,
    durationMinutes: 60,
    recurrenceRule: null,
    exceptions: [],
    notePages: [{ id: "note1", meetingOccurrenceStart: START }],
    ...overrides,
  };
}

const run = (now: Date) => runMeetingAttendanceWrapUp({ now, lastSuccessAt: null, settings: { morningHour: 9 } });

let fake: ReturnType<typeof fakeAttendanceDb>;

beforeEach(() => {
  vi.resetAllMocks();
  fake = fakeAttendanceDb(prisma as never);
  mockList.mockResolvedValue([meeting()] as never);
  mockNotify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
  fake.state.users = [
    { id: "org", firstName: "Dana", lastName: "Cho", timeZone: null },
    { id: "riley", firstName: "Riley", lastName: "Park", timeZone: null },
    { id: "eli", firstName: "Eli", lastName: "Ruiz", timeZone: null },
    { id: "mia", firstName: "Mia", lastName: "Fox", timeZone: null },
    { id: "ava", firstName: "Ava", lastName: "Bell", timeZone: null },
  ];
  fake.state.rows = [
    { userId: "org", occurrenceStart: START, status: "Here", late: false, source: "Marker" },
    { userId: "ava", occurrenceStart: START, status: "Absent", late: false, source: "Marker" },
  ];
});

const calls = (eventType: string) => mockNotify.mock.calls.filter(([a]) => a.eventType === eventType).map(([a]) => a);

describe("runMeetingAttendanceWrapUp", () => {
  it("only looks at meetings with notes and self check-in off", async () => {
    await run(END);
    expect(mockList).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { attendanceMode: "Roster", OR: [{ meetingType: { not: null } }, { notebookId: { not: null } }] },
      }),
    );
  });

  it("tells the organizer at the end who isn't marked, linking to the note", async () => {
    await run(new Date(END.getTime() + 60_000));
    const [wrap] = calls("meeting.attendance_wrap_up");
    expect(wrap).toMatchObject({
      recipients: [{ userId: "org" }],
      message: {
        vars: { itemTitle: "Design sync", count: "3", itemDetail: "Riley, Eli and Mia." },
        link: "/documents/note1",
        scheduledMeetingId: "m1",
      },
    });
    expect(calls("meeting.marked_absent")).toEqual([]);
  });

  it("names one person when only one isn't marked", async () => {
    fake.state.rows.push(
      { userId: "eli", occurrenceStart: START, status: "Here", late: false, source: "Marker" },
      { userId: "mia", occurrenceStart: START, status: "Excused", late: false, source: "Marker" },
    );
    await run(END);
    expect(calls("meeting.attendance_wrap_up")[0]!.message).toMatchObject({
      copyKey: "meeting.attendance_wrap_up.one",
      vars: { itemTitle: "Design sync", personName: "Riley Park" },
    });
  });

  it("leaves out people with a pending request and optional people", async () => {
    fake.state.pending = [{ userId: "mia", occurrenceStart: START }];
    await run(END);
    expect(calls("meeting.attendance_wrap_up")[0]!.message.vars).toMatchObject({
      count: "2",
      itemDetail: "Riley and Eli.",
    });
  });

  it("sends nothing before the meeting ends, and once at the end", async () => {
    await run(new Date(END.getTime() - 60_000));
    expect(mockNotify).not.toHaveBeenCalled();
    await run(END);
    await run(new Date(END.getTime() + 5 * 60_000));
    expect(calls("meeting.attendance_wrap_up")).toHaveLength(1);
  });

  it("sends nothing at the end when everyone is marked", async () => {
    fake.state.rows.push(
      ...["riley", "eli", "mia"].map((userId) => ({
        userId,
        occurrenceStart: START,
        status: "Here",
        late: false,
        source: "Marker",
      })),
    );
    await run(END);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("the next morning, reminds the organizer once and tells marker absents once", async () => {
    await run(END);
    await run(MORNING);
    await run(new Date(MORNING.getTime() + 5 * 60_000));
    const notTaken = calls("meeting.attendance_not_taken");
    expect(notTaken).toHaveLength(1);
    expect(notTaken[0]!.message.vars).toEqual({ itemTitle: "Design sync", itemDetail: "Riley, Eli and Mia." });
    const absent = calls("meeting.marked_absent");
    expect(absent).toHaveLength(1);
    expect(absent[0]).toMatchObject({
      recipients: [{ userId: "ava" }],
      message: {
        copyKey: "meeting.marked_absent.marker",
        vars: { itemTitle: "Design sync", personName: "Dana Cho", when: "Dec 24" },
      },
    });
  });

  it("doesn't send the next-morning reminder before the morning hour", async () => {
    await run(new Date(MORNING.getTime() - 60_000));
    expect(calls("meeting.attendance_not_taken")).toEqual([]);
    expect(calls("meeting.marked_absent")).toEqual([]);
  });

  it("doesn't tell people changed back to Here, excused, optional or System-marked people", async () => {
    fake.state.rows = [
      { userId: "ava", occurrenceStart: START, status: "Here", late: false, source: "Marker" },
      { userId: "eli", occurrenceStart: START, status: "Excused", late: false, source: "Marker" },
      { userId: "opt", occurrenceStart: START, status: "Absent", late: false, source: "Marker" },
      { userId: "mia", occurrenceStart: START, status: "Absent", late: false, source: "System" },
    ];
    await run(MORNING);
    expect(calls("meeting.marked_absent")).toEqual([]);
  });

  it("stops after 48 hours", async () => {
    await run(new Date(END.getTime() + 49 * 3_600_000));
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips meetings where the organizer is the only person", async () => {
    mockList.mockResolvedValue([meeting({ participantUserIds: ["org"], optionalUserIds: [] })] as never);
    await run(END);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("falls back to the meeting page when the sitting has no note", async () => {
    mockList.mockResolvedValue([meeting({ notePages: [] })] as never);
    await run(END);
    expect(calls("meeting.attendance_wrap_up")[0]!.message.link).toBe(
      `/calendar/meeting/m1?occurrence=${encodeURIComponent(START.toISOString())}`,
    );
  });

  it("retries a failed send next run and reports the failure", async () => {
    mockNotify.mockRejectedValueOnce(new Error("down"));
    const first = await run(END);
    expect(first.failed).toBe(1);
    await run(new Date(END.getTime() + 5 * 60_000));
    expect(calls("meeting.attendance_wrap_up")).toHaveLength(2);
    expect(fake.state.logs.map((l) => l.kind)).toEqual(["WrapUp"]);
  });
});

describe("Can’t make it requests still waiting", () => {
  const H = 3_600_000;
  const waitingMeeting = (over: Record<string, unknown> = {}) => ({
    id: "m2",
    title: "Prod Tales",
    status: "Confirmed",
    organizerId: "org",
    selectedAt: START,
    createdAt: START,
    durationMinutes: 60,
    recurrenceRule: null,
    externalEventId: null,
    exceptions: [],
    ...over,
  });
  const request = (userId: string, firstName: string, reason: string, meetingOver: Record<string, unknown> = {}) => ({
    userId,
    reason,
    occurrenceStart: START,
    user: { firstName, lastName: "Bell" },
    meeting: waitingMeeting(meetingOver),
  });

  beforeEach(() => {
    mockList.mockResolvedValue([] as never);
    fake.state.waiting = [request("ava", "Ava", "Exam at 7")];
  });

  it("reminds the organizer once, 48 hours after the end, with the person and reason", async () => {
    await run(new Date(END.getTime() + 47 * H));
    expect(calls("meeting.excuse_requested")).toEqual([]);
    await run(new Date(END.getTime() + 48 * H));
    await run(new Date(END.getTime() + 49 * H));
    const sent = calls("meeting.excuse_requested");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      recipients: [{ userId: "org" }],
      message: {
        copyKey: "meeting.excuse_requested.waiting",
        vars: { personName: "Ava Bell", itemTitle: "Prod Tales", when: "Thu, Dec 17", itemDetail: "Exam at 7" },
        link: `/calendar/meeting/m2?occurrence=${encodeURIComponent(START.toISOString())}`,
        scheduledMeetingId: "m2",
        dedupKey: expect.stringContaining("ExcuseRequestWaiting"),
      },
    });
    expect(fake.state.logs).toEqual([expect.objectContaining({ scheduledMeetingId: "m2", userId: "org", kind: "ExcuseRequestWaiting" })]);
  });

  it("sends one reminder for several requests on the same sitting", async () => {
    fake.state.waiting = [request("ava", "Ava", "Exam"), request("eli", "Eli", "Sick")];
    await run(new Date(END.getTime() + 48 * H));
    const sent = calls("meeting.excuse_requested");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.message).toMatchObject({
      copyKey: "meeting.excuse_requested.waiting_many",
      vars: { count: "2", itemDetail: "Ava and Eli." },
    });
  });

  it("uses a rescheduled sitting’s own end", async () => {
    const overrideStart = new Date(START.getTime() + 24 * H);
    fake.state.waiting = [
      request("ava", "Ava", "Exam", {
        recurrenceRule: "FREQ=WEEKLY",
        exceptions: [{ originalStart: START, overrideStart, overrideDurationMin: 60, cancelled: false }],
      }),
    ];
    await run(new Date(END.getTime() + 48 * H));
    expect(calls("meeting.excuse_requested")).toEqual([]);
    await run(new Date(overrideStart.getTime() + 49 * H));
    expect(calls("meeting.excuse_requested")).toHaveLength(1);
  });

  it("skips cancelled meetings and sittings, and requests past the change window", async () => {
    fake.state.waiting = [request("ava", "Ava", "Exam", { status: "Cancelled" })];
    await run(new Date(END.getTime() + 48 * H));
    fake.state.waiting = [
      request("ava", "Ava", "Exam", {
        recurrenceRule: "FREQ=WEEKLY",
        exceptions: [{ originalStart: START, overrideStart: null, overrideDurationMin: null, cancelled: true }],
      }),
    ];
    await run(new Date(END.getTime() + 48 * H));
    fake.state.waiting = [request("ava", "Ava", "Exam")];
    await run(new Date(END.getTime() + 7 * 24 * H));
    expect(calls("meeting.excuse_requested")).toEqual([]);
  });

  it("only asks the database for pending requests", async () => {
    await run(new Date(END.getTime() + 48 * H));
    expect(prisma.meetingExcuseRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ state: "Pending" }) }),
    );
  });

  it("retries a failed send next run and reports the failure", async () => {
    mockNotify.mockRejectedValueOnce(new Error("down"));
    const first = await run(new Date(END.getTime() + 48 * H));
    expect(first.failed).toBe(1);
    expect(fake.state.logs).toEqual([]);
    const second = await run(new Date(END.getTime() + 49 * H));
    expect(second.items).toBe(1);
  });
});

describe("nextMorning", () => {
  it("is the morning hour, Eastern, on the day after the sitting ends", () => {
    expect(nextMorning(END, 9).toISOString()).toBe("2026-12-18T14:00:00.000Z");
    expect(nextMorning(new Date("2026-12-18T04:30:00Z"), 9).toISOString()).toBe("2026-12-18T14:00:00.000Z");
  });

  it("follows daylight saving", () => {
    expect(nextMorning(new Date("2026-03-07T20:00:00Z"), 9).toISOString()).toBe("2026-03-08T13:00:00.000Z");
  });
});
