import { describe, it, expect, beforeEach, vi } from "vitest";
import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { publishAttendanceChange } from "~/calendar/lib/attendance-events.server";
import {
  createExcuseRequest,
  decideExcuseRequest,
  excuseRequestsFor,
  excuseResultResponse,
  withdrawExcuseRequest,
  withdrawRequestsForCancelled,
  withdrawRequestsForRemovedGuests,
} from "~/calendar/lib/excuse-requests.server";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn().mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 }) }));
vi.mock("~/calendar/lib/attendance-write.server", () => ({ setAttendanceStatus: vi.fn() }));
vi.mock("~/calendar/lib/attendance-events.server", () => ({ publishAttendanceChange: vi.fn() }));

type Mocked = Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const p = prisma as unknown as Mocked;

const START = new Date("2026-10-06T23:00:00Z");
const END = new Date("2026-10-07T00:00:00Z");
const DAY = 24 * 3_600_000;
const before = new Date(START.getTime() - 3_600_000);
const during = new Date(START.getTime() + 15 * 60_000);

const MEETING = {
  id: "m1",
  title: "Prod Tales",
  status: "Confirmed",
  organizerId: "org",
  participantUserIds: ["ava", "noor"],
  optionalUserIds: ["noor"],
  selectedAt: START,
  createdAt: new Date("2026-09-01T00:00:00Z"),
  durationMinutes: 60,
  recurrenceRule: null,
  externalEventId: null,
};

const requestRow = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  scheduledMeetingId: "m1",
  occurrenceStart: START,
  userId: "ava",
  reason: "Exam at 7",
  state: "Pending",
  createdAt: before,
  user: { firstName: "Ava", lastName: "Brooks" },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  p.scheduledMeeting.findUnique.mockResolvedValue(MEETING);
  p.meetingException.findFirst.mockResolvedValue(null);
  p.meetingAttendance.findUnique.mockResolvedValue(null);
  p.meetingExcuseRequest.findFirst.mockResolvedValue(null);
  p.meetingExcuseRequest.create.mockImplementation(async ({ data }) => requestRow({ reason: data.reason }));
  p.meetingExcuseRequest.updateMany.mockResolvedValue({ count: 1 });
  p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York", firstName: "Riley", lastName: "Park" });
  vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "ok" } as never);
});

describe("createExcuseRequest", () => {
  const create = (over: Partial<Parameters<typeof createExcuseRequest>[0]> = {}) =>
    createExcuseRequest({ meetingId: "m1", occurrenceStart: START, userId: "ava", reason: " Exam at 7 ", now: before, ...over });

  it("stores the trimmed reason and tells the organizer", async () => {
    const res = await create();
    expect(res).toMatchObject({ kind: "ok", request: { id: "r1", state: "Pending", reason: "Exam at 7", name: "Ava Brooks" } });
    expect(p.meetingExcuseRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { scheduledMeetingId: "m1", occurrenceStart: START, userId: "ava", reason: "Exam at 7" } }),
    );
    const call = vi.mocked(notify).mock.calls[0]![0];
    expect(call.eventType).toBe("meeting.excuse_requested");
    expect(call.recipients).toEqual([{ userId: "org" }]);
    expect(call.message.title).toBe("Ava Brooks can’t make Prod Tales on Tue, Oct 6");
    expect(call.message.body).toBe("“Exam at 7”");
    expect(call.message.link).toBe(`/calendar/meeting/m1?occurrence=${encodeURIComponent(START.toISOString())}`);
    expect(call.message.scheduledMeetingId).toBeUndefined();
    expect(publishAttendanceChange).toHaveBeenCalledWith("m1");
  });

  it("requires a reason", async () => {
    expect(await create({ reason: "   " })).toEqual({ kind: "invalid", error: "Add a reason." });
    expect(await create({ reason: "x".repeat(281) })).toMatchObject({ kind: "invalid" });
    expect(p.meetingExcuseRequest.create).not.toHaveBeenCalled();
    expect(publishAttendanceChange).not.toHaveBeenCalled();
  });

  it("refuses people who aren't invited guests, and the organizer", async () => {
    expect(await create({ userId: "stranger" })).toMatchObject({ kind: "forbidden" });
    expect(await create({ userId: "org" })).toMatchObject({ kind: "forbidden" });
  });

  it("refuses optional guests", async () => {
    expect(await create({ userId: "noor" })).toMatchObject({ kind: "invalid", error: expect.stringContaining("optional") });
  });

  it("refuses once the meeting has started", async () => {
    expect(await create({ now: START })).toEqual({ kind: "invalid", error: "This meeting has already started." });
  });

  it("refuses a cancelled sitting or meeting", async () => {
    p.meetingException.findFirst.mockResolvedValueOnce({ id: "ex" });
    expect(await create()).toEqual({ kind: "invalid", error: "This meeting is cancelled." });
    p.scheduledMeeting.findUnique.mockResolvedValueOnce({ ...MEETING, status: "Cancelled" });
    expect(await create()).toEqual({ kind: "invalid", error: "This meeting is cancelled." });
  });

  it("refuses someone already excused", async () => {
    p.meetingAttendance.findUnique.mockResolvedValueOnce({ status: "Excused" });
    expect(await create()).toEqual({ kind: "invalid", error: "You’re already excused." });
  });

  it("updates the reason of an existing pending request without notifying again", async () => {
    p.meetingExcuseRequest.findFirst.mockResolvedValueOnce({ id: "r1" });
    p.meetingExcuseRequest.update.mockResolvedValueOnce(requestRow({ reason: "New reason" }));
    const res = await create({ reason: "New reason" });
    expect(res).toMatchObject({ kind: "ok", request: { reason: "New reason" } });
    expect(p.meetingExcuseRequest.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "r1" }, data: { reason: "New reason" } }));
    expect(notify).not.toHaveBeenCalled();
    expect(publishAttendanceChange).toHaveBeenCalledWith("m1");
  });

  it("returns the winner when two requests race", async () => {
    p.meetingExcuseRequest.create.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }));
    p.meetingExcuseRequest.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(requestRow());
    expect(await create()).toMatchObject({ kind: "ok", request: { id: "r1" } });
    expect(notify).not.toHaveBeenCalled();
  });

  it("returns not_found for an unknown meeting", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValueOnce(null);
    expect(await create()).toEqual({ kind: "not_found" });
  });
});

describe("withdrawExcuseRequest", () => {
  it("withdraws the caller's own pending request", async () => {
    p.meetingExcuseRequest.findUnique.mockResolvedValueOnce(requestRow());
    const res = await withdrawExcuseRequest({ meetingId: "m1", requestId: "r1", userId: "ava" });
    expect(res).toMatchObject({ kind: "ok", request: { state: "Withdrawn" } });
    expect(p.meetingExcuseRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "r1", state: "Pending" },
      data: { state: "Withdrawn" },
    });
    expect(publishAttendanceChange).toHaveBeenCalledWith("m1");
  });

  it("refuses someone else's request and a request on another meeting", async () => {
    p.meetingExcuseRequest.findUnique.mockResolvedValue(requestRow());
    expect(await withdrawExcuseRequest({ meetingId: "m1", requestId: "r1", userId: "noor" })).toMatchObject({ kind: "forbidden" });
    expect(await withdrawExcuseRequest({ meetingId: "m2", requestId: "r1", userId: "ava" })).toEqual({ kind: "not_found" });
    expect(publishAttendanceChange).not.toHaveBeenCalled();
  });

  it("reports a request that was already decided", async () => {
    p.meetingExcuseRequest.findUnique.mockResolvedValueOnce(requestRow({ state: "Approved" }));
    expect(await withdrawExcuseRequest({ meetingId: "m1", requestId: "r1", userId: "ava" })).toEqual({
      kind: "already_decided",
      state: "Approved",
    });
  });
});

describe("decideExcuseRequest", () => {
  const decide = (over: Partial<Parameters<typeof decideExcuseRequest>[0]> = {}) =>
    decideExcuseRequest({
      meetingId: "m1",
      requestId: "r1",
      decision: "approve",
      actorId: "org",
      actorIsCoreOrAdmin: false,
      now: before,
      ...over,
    });

  beforeEach(() => {
    p.meetingExcuseRequest.findUnique.mockResolvedValue(requestRow());
  });

  it("approving marks the person Excused with the reason as the note and tells them", async () => {
    const res = await decide();
    expect(res).toMatchObject({ kind: "ok", request: { state: "Approved" } });
    expect(p.meetingExcuseRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "r1", state: "Pending" },
      data: { state: "Approved", decidedByUserId: "org", decidedAt: before },
    });
    expect(setAttendanceStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        meetingId: "m1",
        occurrenceStart: START,
        userId: "ava",
        status: "Excused",
        note: "Exam at 7",
        actorId: "org",
        source: "Marker",
      }),
    );
    const call = vi.mocked(notify).mock.calls[0]![0];
    expect(call.eventType).toBe("meeting.excuse_decided");
    expect(call.recipients).toEqual([{ userId: "ava" }]);
    expect(call.message.title).toBe("You’re excused from Prod Tales on Tue, Oct 6");
  });

  it("declining before the start writes no attendance", async () => {
    const res = await decide({ decision: "decline" });
    expect(res).toMatchObject({ kind: "ok", request: { state: "Declined" } });
    expect(setAttendanceStatus).not.toHaveBeenCalled();
    const call = vi.mocked(notify).mock.calls[0]![0];
    expect(call.message.title).toBe("Riley Park declined your request for Prod Tales on Tue, Oct 6");
    expect(call.message.body).toBeNull();
    expect(publishAttendanceChange).toHaveBeenCalledWith("m1");
  });

  it("declining after the start marks an unmarked person Absent", async () => {
    await decide({ decision: "decline", now: during });
    expect(setAttendanceStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: "Absent", expectedStatus: null, source: "Marker", userId: "ava" }),
    );
    expect(vi.mocked(notify).mock.calls[0]![0].message.body).toBe("You’re marked absent.");
  });

  it("declining after the start leaves someone who came as they are", async () => {
    p.meetingAttendance.findUnique.mockResolvedValueOnce({ status: "Here" });
    await decide({ decision: "decline", now: during });
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("won't approve someone already marked here", async () => {
    p.meetingAttendance.findUnique.mockResolvedValueOnce({ status: "Here" });
    expect(await decide()).toEqual({ kind: "invalid", error: "Ava Brooks is already marked here." });
    expect(p.meetingExcuseRequest.updateMany).not.toHaveBeenCalled();
  });

  it("only the organizer or Core can decide", async () => {
    expect(await decide({ actorId: "ava" })).toMatchObject({ kind: "forbidden" });
    expect(await decide({ actorId: "core-1", actorIsCoreOrAdmin: true })).toMatchObject({ kind: "ok" });
  });

  it("follows the 7-day change window, which Core can pass", async () => {
    const late = new Date(END.getTime() + 7 * DAY);
    const res = await decide({ now: late });
    expect(res).toEqual({ kind: "window_closed", endsAt: new Date(END.getTime() + 7 * DAY) });
    expect(p.meetingExcuseRequest.updateMany).not.toHaveBeenCalled();
    expect(await decide({ now: new Date(late.getTime() - 3_600_000) })).toMatchObject({ kind: "ok" });
    expect(await decide({ now: late, actorId: "core-1", actorIsCoreOrAdmin: true })).toMatchObject({ kind: "ok" });
  });

  it("reports a decision someone else already made", async () => {
    p.meetingExcuseRequest.findUnique.mockResolvedValueOnce(requestRow({ state: "Declined" }));
    expect(await decide()).toEqual({ kind: "already_decided", state: "Declined" });
    p.meetingExcuseRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    p.meetingExcuseRequest.findUnique.mockResolvedValueOnce(requestRow()).mockResolvedValueOnce({ state: "Approved" });
    expect(await decide()).toEqual({ kind: "already_decided", state: "Approved" });
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("puts the request back to pending when the attendance write is refused", async () => {
    const endsAt = new Date(END.getTime() + 7 * DAY);
    vi.mocked(setAttendanceStatus).mockResolvedValueOnce({ kind: "window_closed", endsAt });
    expect(await decide()).toEqual({ kind: "window_closed", endsAt });
    expect(p.meetingExcuseRequest.updateMany).toHaveBeenLastCalledWith({
      where: { id: "r1", state: "Approved" },
      data: { state: "Pending", decidedByUserId: null, decidedAt: null },
    });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("excuseRequestsFor", () => {
  it("gives deciders every pending request, oldest first, and the viewer their own", async () => {
    p.meetingExcuseRequest.findMany.mockResolvedValueOnce([
      requestRow({ id: "r2", userId: "zoe", createdAt: during, user: { firstName: "Zoe", lastName: "Patel" } }),
      requestRow({ id: "r1" }),
      requestRow({ id: "r0", userId: "sam", state: "Approved" }),
    ]);
    const res = await excuseRequestsFor({ meetingId: "m1", occurrenceStart: START, viewerId: "org", canDecide: true });
    expect(res.pending.map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(res.mine).toBeNull();
    expect(p.meetingExcuseRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { scheduledMeetingId: "m1", occurrenceStart: START } }),
    );
  });

  it("gives a guest only their own latest request", async () => {
    p.meetingExcuseRequest.findMany.mockResolvedValueOnce([requestRow({ state: "Withdrawn" })]);
    const res = await excuseRequestsFor({ meetingId: "m1", occurrenceStart: START, viewerId: "ava", canDecide: false });
    expect(res).toMatchObject({ mine: { id: "r1", state: "Withdrawn" }, pending: [] });
    expect(p.meetingExcuseRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { scheduledMeetingId: "m1", occurrenceStart: START, userId: "ava" } }),
    );
  });
});

describe("withdraw helpers", () => {
  it("withdraws pending requests of removed guests", async () => {
    expect(await withdrawRequestsForRemovedGuests(p as never, "m1", [])).toBe(0);
    expect(p.meetingExcuseRequest.updateMany).not.toHaveBeenCalled();
    await withdrawRequestsForRemovedGuests(p as never, "m1", ["ava"]);
    expect(p.meetingExcuseRequest.updateMany).toHaveBeenCalledWith({
      where: { scheduledMeetingId: "m1", userId: { in: ["ava"] }, state: "Pending" },
      data: { state: "Withdrawn" },
    });
  });

  it("withdraws pending requests on a cancelled sitting, the rest of a series, or the whole meeting", async () => {
    await withdrawRequestsForCancelled(p as never, "m1", { at: START });
    await withdrawRequestsForCancelled(p as never, "m1", { from: START });
    await withdrawRequestsForCancelled(p as never, "m1");
    const wheres = p.meetingExcuseRequest.updateMany.mock.calls.map((c) => c[0].where);
    expect(wheres).toEqual([
      { scheduledMeetingId: "m1", state: "Pending", occurrenceStart: START },
      { scheduledMeetingId: "m1", state: "Pending", occurrenceStart: { gte: START } },
      { scheduledMeetingId: "m1", state: "Pending" },
    ]);
  });
});

describe("excuseResultResponse", () => {
  it("maps each result to a status", async () => {
    const endsAt = new Date(END.getTime() + 7 * DAY);
    expect(excuseResultResponse({ kind: "not_found" }).status).toBe(404);
    expect(excuseResultResponse({ kind: "forbidden", error: "no" }).status).toBe(403);
    expect(excuseResultResponse({ kind: "invalid", error: "no" }).status).toBe(400);
    const closed = excuseResultResponse({ kind: "window_closed", endsAt });
    expect(closed.status).toBe(403);
    expect(await closed.json()).toEqual({ error: "change_window_closed", endsAt: endsAt.toISOString() });
    const decided = excuseResultResponse({ kind: "already_decided", state: "Approved" });
    expect(decided.status).toBe(409);
    expect(await decided.json()).toEqual({ error: "already_decided", state: "Approved" });
  });
});
