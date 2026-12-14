import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { MAX_SCAN_PAGES, runMeetingNotesNudge, SCAN_PAGE } from "~/jobs/meeting-notes-nudge.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-07-15T15:00:00Z");
// Occurrence 13:00-13:30, ended 90 minutes before NOW — well past the default
// 15-minute delay.
const OCCURRENCE_START = new Date("2026-07-15T13:00:00Z");

function recording(overrides: Record<string, unknown> = {}) {
  return {
    id: "rec1",
    userId: "u1",
    documentName: "doc:page1:body",
    scheduledMeetingId: "m1",
    occurrenceStart: OCCURRENCE_START,
    scheduledMeeting: { title: "Standup", durationMinutes: 30 },
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.meetingRecording = { findMany: vi.fn().mockResolvedValue([recording()]) } as never;
  mockPrisma.meetingReminderLog = {
    create: vi.fn().mockResolvedValue({}),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  } as never;
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockNotify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
});

describe("runMeetingNotesNudge", () => {
  it("queries only Done, not-yet-inserted recordings with a meeting link, touched in the last week", async () => {
    await runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });
    expect(mockPrisma.meetingRecording.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "Done",
          insertedAt: null,
          scheduledMeetingId: { not: null },
          occurrenceStart: { not: null },
          updatedAt: expect.objectContaining({ gte: expect.any(Date) }),
        }),
      }),
    );
  });

  it("scans in a stable oldest-first order", async () => {
    await runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });
    expect(mockPrisma.meetingRecording.findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ orderBy: [{ updatedAt: "asc" }, { id: "asc" }], take: SCAN_PAGE }),
    );
    expect(mockPrisma.meetingRecording.findMany.mock.calls[0][0].where).not.toHaveProperty("OR");
  });

  it("reads the next page past already-nudged rows", async () => {
    const taken = Array.from({ length: SCAN_PAGE }, (_, i) => recording({ id: `old${i}`, userId: `old${i}`, updatedAt: NOW }));
    mockPrisma.meetingRecording.findMany.mockResolvedValueOnce(taken).mockResolvedValueOnce([recording({ id: "new1" })]);
    mockPrisma.meetingReminderLog.create.mockImplementation(async ({ data }: { data: { userId: string } }) => {
      if (data.userId.startsWith("old")) throw Object.assign(new Error("dup"), { code: "P2002" });
      return {};
    });
    const result = await runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });
    expect(mockPrisma.meetingRecording.findMany.mock.calls[1][0].where.OR).toEqual([
      { updatedAt: { gt: NOW } },
      { updatedAt: NOW, id: { gt: `old${SCAN_PAGE - 1}` } },
    ]);
    expect(mockPrisma.meetingRecording.findMany.mock.calls[1][0]).not.toHaveProperty("cursor");
    expect(result).toMatchObject({ items: 1, failed: 0 });
    expect(result.note).toBeUndefined();
  });

  it("nudges the recording's owner once, with the meeting title and a transcript link", async () => {
    const result = await runMeetingNotesNudge({
      now: NOW,
      lastSuccessAt: null,
      settings: { delayMinutes: 15 },
    });

    expect(result.items).toBe(1);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "meeting.transcript_ready",
        recipients: [{ userId: "u1" }],
        message: expect.objectContaining({
          vars: { itemTitle: "Standup" },
          link: "/documents/page1?transcript=rec1",
          scheduledMeetingId: "m1",
          occurrenceStart: OCCURRENCE_START,
          dedupKey: `meeting.TranscriptReady:m1:${OCCURRENCE_START.toISOString()}`,
        }),
      }),
    );
    expect(mockPrisma.meetingReminderLog.create).toHaveBeenCalledWith({
      data: {
        scheduledMeetingId: "m1",
        occurrenceStart: OCCURRENCE_START,
        userId: "u1",
        kind: "TranscriptReady",
      },
    });
  });

  it("is idempotent on a second tick (P2002 on the reminder log)", async () => {
    mockPrisma.meetingReminderLog.create.mockRejectedValue(
      Object.assign(new Error("unique"), { code: "P2002" }),
    );
    const result = await runMeetingNotesNudge({
      now: NOW,
      lastSuccessAt: null,
      settings: { delayMinutes: 15 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips an occurrence that hasn't ended delayMinutes ago yet", async () => {
    mockPrisma.meetingRecording.findMany.mockResolvedValue([
      // Occurrence ends at 14:50 — only 10 minutes before NOW, short of the
      // default 15-minute delay.
      recording({ occurrenceStart: new Date("2026-07-15T14:20:00Z") }),
    ]);
    const result = await runMeetingNotesNudge({
      now: NOW,
      lastSuccessAt: null,
      settings: { delayMinutes: 15 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips a recording with no meeting link", async () => {
    mockPrisma.meetingRecording.findMany.mockResolvedValue([
      recording({ scheduledMeetingId: null, occurrenceStart: null, scheduledMeeting: null }),
    ]);
    const result = await runMeetingNotesNudge({
      now: NOW,
      lastSuccessAt: null,
      settings: { delayMinutes: 15 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips a recording whose documentName isn't a page body", async () => {
    mockPrisma.meetingRecording.findMany.mockResolvedValue([
      recording({ documentName: "presence:room1" }),
    ]);
    const result = await runMeetingNotesNudge({
      now: NOW,
      lastSuccessAt: null,
      settings: { delayMinutes: 15 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("respects a configured delayMinutes", async () => {
    // Occurrence ends 13:30; 90 minutes before NOW, short of a 95-minute delay.
    const result = await runMeetingNotesNudge({
      now: NOW,
      lastSuccessAt: null,
      settings: { delayMinutes: 95 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  describe("failures", () => {
    const run = () => runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });

    it("releases the claim and counts a failed send so the next run retries it", async () => {
      mockNotify.mockRejectedValue(new Error("outbox down"));
      const result = await run();
      expect(result).toMatchObject({ items: 0, failed: 1 });
      expect(mockPrisma.meetingReminderLog.deleteMany).toHaveBeenCalledExactlyOnceWith({
        where: { scheduledMeetingId: "m1", occurrenceStart: OCCURRENCE_START, userId: "u1", kind: "TranscriptReady" },
      });
    });

    it("keeps going after a failed nudge", async () => {
      mockPrisma.meetingRecording.findMany.mockResolvedValue([recording(), recording({ id: "rec2", userId: "u2" })]);
      mockNotify.mockRejectedValueOnce(new Error("outbox down"));
      expect(await run()).toMatchObject({ items: 1, failed: 1 });
    });

    it("does not count a nudge that reached no channel", async () => {
      mockNotify.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });
      expect(await run()).toMatchObject({ items: 0, failed: 0 });
    });

    it("notes when every scan page was full", async () => {
      mockPrisma.meetingRecording.findMany.mockResolvedValue(
        Array.from({ length: SCAN_PAGE }, (_, i) => recording({ id: `r${i}`, documentName: "not-a-page" })),
      );
      expect((await run()).note).toBe(`scanned the oldest ${SCAN_PAGE * MAX_SCAN_PAGES} recordings only`);
      expect(mockPrisma.meetingRecording.findMany).toHaveBeenCalledTimes(MAX_SCAN_PAGES);
    });
  });
});
