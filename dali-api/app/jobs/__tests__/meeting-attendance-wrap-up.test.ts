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

describe("nextMorning", () => {
  it("is the morning hour, Eastern, on the day after the sitting ends", () => {
    expect(nextMorning(END, 9).toISOString()).toBe("2026-12-18T14:00:00.000Z");
    expect(nextMorning(new Date("2026-12-18T04:30:00Z"), 9).toISOString()).toBe("2026-12-18T14:00:00.000Z");
  });

  it("follows daylight saving", () => {
    expect(nextMorning(new Date("2026-03-07T20:00:00Z"), 9).toISOString()).toBe("2026-03-08T13:00:00.000Z");
  });
});
