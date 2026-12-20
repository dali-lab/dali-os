import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/notify.server", () => ({ notify: vi.fn(async () => ({ inApp: 1, emailed: 0, slackDmed: 0 })) }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { runMeetingCheckInCloseOut } from "~/jobs/meeting-check-in-close-out.server";
import { runMeetingAttendanceWrapUp } from "~/jobs/meeting-attendance-wrap-up.server";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";

const START = new Date(Date.now() - 3 * 3_600_000);
START.setUTCSeconds(0, 0);
const END = new Date(START.getTime() + 60 * 60_000);
const AFTER_CLOSE = new Date(END.getTime() + 20 * 60_000);

let ids: Record<"org" | "ava" | "ben" | "cal" | "opt", string>;

async function user(firstName: string) {
  const u = await prisma.user.create({
    data: { firstName, lastName: "Tester", daliEmail: `${firstName.toLowerCase()}-${Math.random()}@example.edu` },
  });
  return u.id;
}

async function meeting(attendanceMode: "SelfCheckIn" | "Roster") {
  return prisma.scheduledMeeting.create({
    data: {
      organizerId: ids.org,
      title: "Prod Tales",
      durationMinutes: 60,
      scopeType: "None",
      ownerCalendarEmail: "org@example.edu",
      status: "Confirmed",
      selectedAt: START,
      participantUserIds: [ids.ava, ids.ben, ids.cal, ids.opt],
      optionalUserIds: [ids.opt],
      attendanceMode,
      meetingType: "Team",
      selfCheckInSince: attendanceMode === "SelfCheckIn" ? new Date(START.getTime() - 86_400_000) : null,
    },
  });
}

const statuses = async (meetingId: string) =>
  Object.fromEntries(
    (
      await prisma.meetingAttendance.findMany({
        where: { scheduledMeetingId: meetingId },
        select: { userId: true, status: true, source: true },
      })
    ).map((r) => [r.userId, `${r.status}/${r.source}`]),
  );

const sentTypes = () => vi.mocked(notify).mock.calls.map(([a]) => `${a.eventType}:${a.recipients[0]!.userId}`).sort();

beforeEach(async () => {
  vi.mocked(notify).mockClear();
  ids = {
    org: await user("Riley"),
    ava: await user("Ava"),
    ben: await user("Ben"),
    cal: await user("Cal"),
    opt: await user("Opt"),
  };
});

describe("meeting-check-in-close-out (database)", () => {
  it("marks people who didn't check in absent with history, once, and skips pending requests", async () => {
    const m = await meeting("SelfCheckIn");
    await setAttendanceStatus({
      meetingId: m.id,
      occurrenceStart: START,
      userId: ids.ava,
      status: "Here",
      actorId: ids.ava,
      source: "Scan",
      now: new Date(START.getTime() + 2 * 60_000),
    });
    await prisma.meetingExcuseRequest.create({
      data: { scheduledMeetingId: m.id, occurrenceStart: START, userId: ids.cal, reason: "Exam" },
    });

    const run = () => runMeetingCheckInCloseOut({ now: AFTER_CLOSE, lastSuccessAt: null, settings: { lookbackHours: 24 } });
    expect(await run()).toMatchObject({ items: 1, failed: 0 });

    expect(await statuses(m.id)).toEqual({
      [ids.ava]: "Here/Scan",
      [ids.ben]: "Absent/System",
      [ids.org]: "Absent/System",
    });
    const history = await prisma.meetingAttendanceChange.findMany({
      where: { scheduledMeetingId: m.id, source: "System" },
      select: { userId: true, toStatus: true, actorUserId: true },
    });
    expect(history).toHaveLength(2);
    expect(history.every((h) => h.toStatus === "Absent" && h.actorUserId === null)).toBe(true);
    expect(sentTypes()).toEqual([`meeting.check_in_closed:${ids.org}`, `meeting.marked_absent:${ids.ben}`]);

    vi.mocked(notify).mockClear();
    expect(await run()).toMatchObject({ items: 0, failed: 0 });
    expect(notify).not.toHaveBeenCalled();
    expect(
      await prisma.meetingReminderLog.count({ where: { scheduledMeetingId: m.id, kind: { in: ["CheckInClose", "MarkedAbsent"] } } }),
    ).toBe(2);
  });

  it("reopens a sitting moved into the future, clearing only System absents", async () => {
    const m = await meeting("SelfCheckIn");
    await runMeetingCheckInCloseOut({ now: AFTER_CLOSE, lastSuccessAt: null, settings: { lookbackHours: 24 } });
    const later = new Date(Date.now() + 2 * 86_400_000);
    await prisma.scheduledMeeting.update({ where: { id: m.id }, data: { selectedAt: later } });
    await prisma.meetingAttendance.updateMany({ where: { scheduledMeetingId: m.id }, data: { occurrenceStart: later } });
    await prisma.meetingReminderLog.updateMany({ where: { scheduledMeetingId: m.id }, data: { occurrenceStart: later } });

    await runMeetingCheckInCloseOut({ now: new Date(), lastSuccessAt: null, settings: { lookbackHours: 24 } });
    const rows = await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: m.id }, select: { status: true } });
    expect(rows.every((r) => r.status === null)).toBe(true);
    expect(await prisma.meetingReminderLog.count({ where: { scheduledMeetingId: m.id } })).toBe(0);
  });
});

describe("meeting-attendance-wrap-up (database)", () => {
  it("sends the end reminder once and leaves self check-in meetings to close-out", async () => {
    const roster = await meeting("Roster");
    await meeting("SelfCheckIn");
    const run = (now: Date) => runMeetingAttendanceWrapUp({ now, lastSuccessAt: null, settings: { morningHour: 9 } });
    await run(new Date(END.getTime() + 60_000));
    await run(new Date(END.getTime() + 6 * 60_000));
    expect(sentTypes()).toEqual([`meeting.attendance_wrap_up:${ids.org}`]);
    expect(
      await prisma.meetingReminderLog.count({ where: { scheduledMeetingId: roster.id, kind: "WrapUp" } }),
    ).toBe(1);
  });

  it("reminds the organizer once about a request still pending 48 hours after the end", async () => {
    const m = await meeting("SelfCheckIn");
    await prisma.meetingExcuseRequest.create({
      data: { scheduledMeetingId: m.id, occurrenceStart: START, userId: ids.cal, reason: "Exam" },
    });
    await prisma.meetingExcuseRequest.create({
      data: { scheduledMeetingId: m.id, occurrenceStart: START, userId: ids.ben, reason: "Sick", state: "Withdrawn" },
    });
    const run = (now: Date) => runMeetingAttendanceWrapUp({ now, lastSuccessAt: null, settings: { morningHour: 9 } });
    const at48 = new Date(END.getTime() + 48 * 3_600_000);
    await run(new Date(at48.getTime() - 60_000));
    expect(sentTypes()).toEqual([]);
    await run(at48);
    await run(new Date(at48.getTime() + 5 * 60_000));
    expect(sentTypes()).toEqual([`meeting.excuse_requested:${ids.org}`]);
    expect(vi.mocked(notify).mock.calls[0]![0].message).toMatchObject({
      copyKey: "meeting.excuse_requested.waiting",
      vars: { personName: "Cal Tester", itemDetail: "Exam" },
    });
    expect(
      await prisma.meetingReminderLog.count({ where: { scheduledMeetingId: m.id, kind: "ExcuseRequestWaiting" } }),
    ).toBe(1);
  });
});
