import { describe, it, expect, beforeEach, vi } from "vitest";
import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { createTimeEntry } from "~/calendar/lib/time-entry-writes.server";
import { markMeetingAttendance } from "~/calendar/lib/meeting-roster.server";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/time-entry-writes.server", () => ({
  createTimeEntry: vi.fn().mockResolvedValue({}),
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
});

describe("markMeetingAttendance", () => {
  const p = prisma as unknown as {
    scheduledMeeting: { findUnique: ReturnType<typeof vi.fn> };
    meetingAttendance: {
      findFirst: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
  };

  beforeEach(() => {
    p.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      projectId: "proj-1",
      organizerId: "org-1",
      participantUserIds: ["u2"],
      durationMinutes: 60,
      selectedAt: new Date("2026-09-10T15:00:00Z"),
      createdAt: new Date("2026-09-01T12:00:00Z"),
      recurrenceRule: "FREQ=WEEKLY",
      externalEventId: null,
    });
    p.meetingAttendance.upsert.mockResolvedValue({ id: "att1" });
    p.meetingAttendance.findUnique.mockResolvedValue(null);
    vi.mocked(prisma.timeEntry.findUnique).mockResolvedValue(null);
    (prisma as unknown as { meetingException: unknown }).meetingException = {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    };
  });

  it("marks one week of a recurring meeting and logs that week's hours", async () => {
    const week3 = new Date("2026-09-24T15:00:00Z");
    const res = await markMeetingAttendance("m1", "u2", true, "org-1", week3);

    expect(res).toEqual({ ok: true });
    const key = { scheduledMeetingId: "m1", occurrenceStart: week3, userId: "u2" };
    expect(p.meetingAttendance.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { scheduledMeetingId_occurrenceStart_userId: key } }),
    );
    expect(createTimeEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        ...key,
        source: "Meeting",
        date: week3,
        startTime: week3,
        endTime: new Date("2026-09-24T16:00:00Z"),
        hours: 1,
      }),
      { kind: "member", userId: "org-1" },
      prisma,
    );
  });

  it("emits the mark as the marker, once, with the occurrence and the person", async () => {
    const week3 = new Date("2026-09-24T15:00:00Z");
    await markMeetingAttendance("m1", "u2", true, "org-1", week3);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.attendance_marked",
      entityId: "att1",
      actor: { kind: "member", userId: "org-1" },
      data: { meetingId: "m1", occurrenceStart: week3.toISOString(), userId: "u2", present: true },
    });
  });

  it("emits again when the mark flips, but not when it is unchanged", async () => {
    const week3 = new Date("2026-09-24T15:00:00Z");
    p.meetingAttendance.findUnique.mockResolvedValue({ present: true });
    await markMeetingAttendance("m1", "u2", true, "org-1", week3);
    expect(emit).not.toHaveBeenCalled();
    await markMeetingAttendance("m1", "u2", false, "org-1", week3);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({ data: expect.objectContaining({ present: false }) }));
  });

  it("emits nothing and writes no hours when the attendance write throws", async () => {
    p.meetingAttendance.upsert.mockRejectedValueOnce(new Error("db down"));
    await expect(markMeetingAttendance("m1", "u2", true, "org-1")).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
    expect(createTimeEntry).not.toHaveBeenCalled();
  });

  it("emits nothing for someone who isn't on the roster", async () => {
    p.meetingAttendance.findFirst.mockResolvedValue(null);
    await markMeetingAttendance("m1", "stranger", true, "org-1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("leaves hours the person logged themselves alone when they are marked absent", async () => {
    const week2 = new Date("2026-09-17T15:00:00Z");
    await markMeetingAttendance("m1", "u2", false, "org-1", week2);

    expect(prisma.timeEntry.deleteMany).not.toHaveBeenCalled();
    expect(createTimeEntry).not.toHaveBeenCalled();
  });

  it("does not overwrite hours that already exist when marked present", async () => {
    vi.mocked(prisma.timeEntry.findUnique).mockResolvedValue({ id: "te1" } as never);
    await markMeetingAttendance("m1", "u2", true, "org-1", new Date("2026-09-24T15:00:00Z"));

    expect(createTimeEntry).not.toHaveBeenCalled();
  });

  describe("scans", () => {
    const week2 = new Date("2026-09-17T15:00:00Z");

    it("refuse a cancelled meeting", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue({
        id: "m1", status: "Cancelled", projectId: null, organizerId: "org-1", participantUserIds: ["u2"],
        durationMinutes: 60, selectedAt: new Date("2026-09-10T15:00:00Z"), createdAt: new Date(), recurrenceRule: null, externalEventId: null,
      });
      const res = await markMeetingAttendance("m1", "u2", true, "org-1", week2, { refuseCancelled: true });
      expect(res).toEqual({ ok: false, error: "This meeting is cancelled", status: 400 });
      expect(p.meetingAttendance.upsert).not.toHaveBeenCalled();
    });

    it("refuse an occurrence that was cancelled, and look it up at the occurrence on screen", async () => {
      const exceptions = (prisma as unknown as { meetingException: { findFirst: ReturnType<typeof vi.fn> } }).meetingException;
      exceptions.findFirst.mockResolvedValue({ id: "ex1" });
      const res = await markMeetingAttendance("m1", "u2", true, "org-1", week2, { refuseCancelled: true });
      expect(res).toEqual({ ok: false, error: "This meeting is cancelled", status: 400 });
      expect(exceptions.findFirst.mock.calls[0]![0].where).toMatchObject({
        scheduledMeetingId: "m1",
        cancelled: true,
        originalStart: { lte: new Date(week2.getTime() + 15 * 60_000) },
      });
      expect(p.meetingAttendance.upsert).not.toHaveBeenCalled();
    });

    it("mark a live occurrence", async () => {
      const res = await markMeetingAttendance("m1", "u2", true, "org-1", week2, { refuseCancelled: true });
      expect(res).toEqual({ ok: true });
    });
  });

  it("does not check for cancellations when a roster toggle doesn't ask", async () => {
    const exceptions = (prisma as unknown as { meetingException: { findFirst: ReturnType<typeof vi.fn> } }).meetingException;
    await markMeetingAttendance("m1", "u2", true, "org-1", new Date("2026-09-17T15:00:00Z"));
    expect(exceptions.findFirst).not.toHaveBeenCalled();
  });

  it("refuses someone who isn't on the roster", async () => {
    p.meetingAttendance.findFirst.mockResolvedValue(null);
    const res = await markMeetingAttendance("m1", "stranger", true, "org-1");
    expect(res).toEqual({ ok: false, error: "User was not invited to this meeting", status: 400 });
    expect(p.meetingAttendance.upsert).not.toHaveBeenCalled();
  });
});
