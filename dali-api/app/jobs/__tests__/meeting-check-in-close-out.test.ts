import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/due-meetings.server", () => ({ listMeetingsWithOccurrenceIn: vi.fn() }));
vi.mock("~/calendar/lib/attendance-write.server", () => ({ setAttendanceStatus: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { listMeetingsWithOccurrenceIn } from "~/calendar/lib/due-meetings.server";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { runMeetingCheckInCloseOut, summaryLine } from "~/jobs/meeting-check-in-close-out.server";
import { fakeAttendanceDb } from "./meeting-attendance-fakes";

const mockNotify = vi.mocked(notify);
const mockList = vi.mocked(listMeetingsWithOccurrenceIn);
const mockSet = vi.mocked(setAttendanceStatus);

const START = new Date("2026-12-18T00:00:00Z");
const END = new Date(START.getTime() + 90 * 60_000);
const CLOSES = new Date(END.getTime() + 15 * 60_000);
const NOW = new Date(CLOSES.getTime() + 2 * 60_000);

function meeting(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    title: "Prod Tales",
    organizerId: "org",
    participantUserIds: ["ava", "ben", "cal", "dee", "eli"],
    optionalUserIds: ["eli"],
    selfCheckInSince: new Date(START.getTime() - 24 * 3_600_000),
    selectedAt: START,
    durationMinutes: 90,
    recurrenceRule: null,
    exceptions: [],
    ...overrides,
  };
}

const run = (now = NOW) => runMeetingCheckInCloseOut({ now, lastSuccessAt: null, settings: { lookbackHours: 24 } });

let fake: ReturnType<typeof fakeAttendanceDb>;

beforeEach(() => {
  vi.resetAllMocks();
  fake = fakeAttendanceDb(prisma as never);
  mockSet.mockImplementation(fake.setStatus as never);
  fake.state.logMeeting = {
    selectedAt: START,
    createdAt: START,
    durationMinutes: 90,
    recurrenceRule: null,
    externalEventId: null,
    exceptions: [],
  };
  mockList.mockResolvedValue([meeting()] as never);
  mockNotify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
  fake.state.users = [
    { id: "org", firstName: "Riley", lastName: "Park", timeZone: null },
    { id: "ben", firstName: "Ben", lastName: "Ode", timeZone: "America/Los_Angeles" },
    { id: "cal", firstName: "Cal", lastName: "Ito", timeZone: null },
  ];
  fake.state.rows = [
    { userId: "ava", occurrenceStart: START, status: "Here", late: true, source: "SelfCheckIn" },
    { userId: "dee", occurrenceStart: START, status: "Excused", late: false, source: "Marker" },
  ];
});

const sentTo = (eventType: string) =>
  mockNotify.mock.calls.filter(([a]) => a.eventType === eventType).map(([a]) => a.recipients[0]!.userId);

describe("runMeetingCheckInCloseOut", () => {
  it("only looks at meetings with self check-in on", async () => {
    await run();
    expect(mockList).toHaveBeenCalledWith(
      expect.objectContaining({ where: { attendanceMode: "SelfCheckIn", selfCheckInSince: { not: null } } }),
    );
  });

  it("marks required people with no check-in absent as System, including the organizer", async () => {
    const result = await run();
    const marked = mockSet.mock.calls.map(([i]) => i.userId).sort();
    expect(marked).toEqual(["ben", "cal", "org"]);
    for (const [input] of mockSet.mock.calls) {
      expect(input).toMatchObject({
        meetingId: "m1",
        occurrenceStart: START,
        status: "Absent",
        expectedStatus: null,
        actorId: null,
        source: "System",
      });
    }
    expect(result.items).toBe(1);
  });

  it("skips optional, excused, already-here and pending-request people", async () => {
    fake.state.pending = [{ userId: "cal", occurrenceStart: START }];
    await run();
    const marked = mockSet.mock.calls.map(([i]) => i.userId);
    expect(marked).not.toContain("eli");
    expect(marked).not.toContain("dee");
    expect(marked).not.toContain("ava");
    expect(marked).not.toContain("cal");
  });

  it("tells each person marked absent, but not the organizer, with the organizer and deadline in their zone", async () => {
    await run();
    expect(sentTo("meeting.marked_absent").sort()).toEqual(["ben", "cal"]);
    const ben = mockNotify.mock.calls.find(([a]) => a.recipients[0]!.userId === "ben")![0];
    expect(ben.message).toMatchObject({
      copyKey: "meeting.marked_absent",
      vars: { itemTitle: "Prod Tales", personName: "Riley Park", when: "Dec 24" },
      link: `/calendar/meeting/m1?occurrence=${encodeURIComponent(START.toISOString())}`,
    });
  });

  it("sends the organizer one summary with counts", async () => {
    await run();
    expect(sentTo("meeting.check_in_closed")).toEqual(["org"]);
    const call = mockNotify.mock.calls.find(([a]) => a.eventType === "meeting.check_in_closed")![0];
    expect(call.message.vars).toEqual({
      itemTitle: "Prod Tales",
      count: "3",
      itemDetail: "1 of 4 here · 1 excused · 1 late",
    });
  });

  it("runs once per sitting", async () => {
    await run();
    const calls = mockNotify.mock.calls.length;
    await run(new Date(NOW.getTime() + 5 * 60_000));
    expect(mockNotify.mock.calls.length).toBe(calls);
    expect(mockSet).toHaveBeenCalledTimes(3);
  });

  it("waits until the check-in window has closed", async () => {
    await run(new Date(CLOSES.getTime() - 60_000));
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("leaves sittings whose window opened before self check-in was turned on", async () => {
    mockList.mockResolvedValue([meeting({ selfCheckInSince: new Date(START.getTime() + 60_000) })] as never);
    await run();
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("closes a rescheduled sitting at its override end", async () => {
    const overrideStart = new Date(START.getTime() + 3 * 3_600_000);
    mockList.mockResolvedValue([
      meeting({
        recurrenceRule: "FREQ=WEEKLY",
        exceptions: [{ originalStart: START, overrideStart, overrideDurationMin: 60, cancelled: false }],
      }),
    ] as never);
    await run();
    expect(mockSet).not.toHaveBeenCalled();
    await run(new Date(overrideStart.getTime() + 76 * 60_000));
    expect(mockSet.mock.calls.every(([i]) => i.occurrenceStart?.getTime() === START.getTime())).toBe(true);
    expect(mockSet).toHaveBeenCalledTimes(3);
  });

  it("skips cancelled sittings", async () => {
    mockList.mockResolvedValue([
      meeting({
        recurrenceRule: "FREQ=WEEKLY",
        exceptions: [{ originalStart: START, overrideStart: null, overrideDurationMin: null, cancelled: true }],
      }),
    ] as never);
    await run();
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("does not notify someone changed back to Here before the notice goes out", async () => {
    mockSet.mockImplementation(async (input: any) => {
      const result = await fake.setStatus(input);
      if (input.userId === "cal") fake.state.rows.find((r) => r.userId === "cal")!.status = "Here";
      return result as never;
    });
    await run();
    expect(sentTo("meeting.marked_absent")).toEqual(["ben"]);
  });

  it("closes quietly when everyone checked in", async () => {
    mockList.mockResolvedValue([meeting({ participantUserIds: ["ava"], optionalUserIds: [] })] as never);
    fake.state.rows.push({ userId: "org", occurrenceStart: START, status: "Here", late: false, source: "Scan" });
    await run();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(fake.state.logs.map((l) => l.kind)).toEqual(["CheckInClose"]);
  });

  it("retries the sitting next run when a write fails, and reports the failure", async () => {
    mockSet.mockImplementationOnce(async () => {
      throw new Error("db down");
    });
    const first = await run();
    expect(first.failed).toBeGreaterThan(0);
    expect(sentTo("meeting.check_in_closed")).toEqual([]);
    await run(new Date(NOW.getTime() + 5 * 60_000));
    expect(sentTo("meeting.check_in_closed")).toEqual(["org"]);
  });

  it("retries a member notice that failed without repeating ones that went out", async () => {
    mockNotify.mockImplementation(async (args: any) => {
      if (args.recipients[0].userId === "cal" && mockNotify.mock.calls.length < 3) throw new Error("slack down");
      return { inApp: 1, emailed: 0, slackDmed: 0 };
    });
    await run();
    await run(new Date(NOW.getTime() + 5 * 60_000));
    expect(sentTo("meeting.marked_absent").sort()).toEqual(["ben", "cal", "cal"]);
    expect(sentTo("meeting.check_in_closed")).toEqual(["org"]);
  });

  it("reopens a sitting moved into the future after close-out", async () => {
    await run();
    const later = new Date(NOW.getTime() + 2 * 24 * 3_600_000);
    fake.state.logMeeting = {
      selectedAt: START,
      createdAt: START,
      durationMinutes: 90,
      recurrenceRule: "FREQ=WEEKLY",
      externalEventId: null,
      exceptions: [{ originalStart: START, overrideStart: later, overrideDurationMin: null, cancelled: false }],
    };
    mockList.mockResolvedValue([]);
    mockSet.mockClear();
    const result = await run(new Date(NOW.getTime() + 10 * 60_000));
    expect(mockSet.mock.calls.map(([i]) => i.userId).sort()).toEqual(["ben", "cal", "org"]);
    for (const [input] of mockSet.mock.calls) {
      expect(input).toMatchObject({ status: null, expectedStatus: "Absent", source: "System" });
    }
    expect(fake.state.logs).toEqual([]);
    expect(fake.state.rows.find((r) => r.userId === "ava")!.status).toBe("Here");
    expect(result.items).toBe(1);
  });

  it("keeps a sitting closed when it has not moved", async () => {
    await run();
    fake.state.logMeeting = {
      selectedAt: START,
      createdAt: START,
      durationMinutes: 90,
      recurrenceRule: null,
      externalEventId: null,
      exceptions: [],
    };
    mockSet.mockClear();
    await run(new Date(NOW.getTime() + 10 * 60_000));
    expect(mockSet).not.toHaveBeenCalled();
    expect(fake.state.logs.some((l) => l.kind === "CheckInClose")).toBe(true);
  });
});

describe("summaryLine", () => {
  it("leaves out zero excused and late", () => {
    expect(summaryLine({ here: 61, denominator: 75, excused: 0, late: 0 })).toBe("61 of 75 here");
    expect(summaryLine({ here: 61, denominator: 75, excused: 2, late: 9 })).toBe("61 of 75 here · 2 excused · 9 late");
  });
});
