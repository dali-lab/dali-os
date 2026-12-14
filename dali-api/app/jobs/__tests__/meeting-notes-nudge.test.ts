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
const mockQuery = vi.fn();
const sqlOf = (call: unknown[]) => (call[0] as string[]).join("?");
const paramsOf = (call: unknown[]) => call.slice(1);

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
    title: "Standup",
    durationMinutes: 30,
    updatedAt: NOW,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  (prisma as unknown as { $queryRaw: ReturnType<typeof vi.fn> }).$queryRaw = mockQuery;
  mockQuery.mockResolvedValue([recording()]);
  mockPrisma.meetingReminderLog = {
    create: vi.fn().mockResolvedValue({}),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  } as never;
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockNotify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
});

describe("runMeetingNotesNudge", () => {
  it("queries Done, not-yet-inserted recordings with a meeting, skipping ones already nudged", async () => {
    await runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });
    const sql = sqlOf(mockQuery.mock.calls[0]);
    expect(sql).toContain(`r."status" = 'Done'`);
    expect(sql).toContain(`r."insertedAt" IS NULL`);
    expect(sql).toContain(`JOIN "ScheduledMeeting"`);
    expect(sql).toMatch(/NOT EXISTS \([\s\S]*"MeetingReminderLog"[\s\S]*'TranscriptReady'/);
    expect(sql).toMatch(/ORDER BY r."updatedAt", r."id"/);
  });

  it("starts the scan a week back and reads one row past the page", async () => {
    await runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });
    expect(paramsOf(mockQuery.mock.calls[0])).toEqual([
      new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000),
      "",
      SCAN_PAGE + 1,
    ]);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("reads the next page after the last row it handled", async () => {
    const first = Array.from({ length: SCAN_PAGE + 1 }, (_, i) =>
      recording({ id: `r${String(i).padStart(4, "0")}`, userId: `u${i}`, documentName: "not-a-page" }),
    );
    mockQuery.mockResolvedValueOnce(first).mockResolvedValueOnce([recording({ id: "new1" })]);
    const result = await runMeetingNotesNudge({ now: NOW, lastSuccessAt: null, settings: { delayMinutes: 15 } });
    expect(paramsOf(mockQuery.mock.calls[1]).slice(0, 2)).toEqual([NOW, first[SCAN_PAGE - 1].id]);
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
    mockQuery.mockResolvedValue([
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

  it("skips a recording whose documentName isn't a page body", async () => {
    mockQuery.mockResolvedValue([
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
      mockQuery.mockResolvedValue([recording(), recording({ id: "rec2", userId: "u2" })]);
      mockNotify.mockRejectedValueOnce(new Error("outbox down"));
      expect(await run()).toMatchObject({ items: 1, failed: 1 });
    });

    it("does not count a nudge that reached no channel", async () => {
      mockNotify.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });
      expect(await run()).toMatchObject({ items: 0, failed: 0 });
    });

    it("notes when rows remain after the last scan page", async () => {
      mockQuery.mockResolvedValue(
        Array.from({ length: SCAN_PAGE + 1 }, (_, i) => recording({ id: `r${i}`, documentName: "not-a-page" })),
      );
      expect((await run()).note).toBe(`checked the oldest ${SCAN_PAGE * MAX_SCAN_PAGES} waiting recordings only`);
      expect(mockQuery).toHaveBeenCalledTimes(MAX_SCAN_PAGES);
    });

    it("does not note a scan limit when the last page is exactly full", async () => {
      const full = Array.from({ length: SCAN_PAGE + 1 }, (_, i) => recording({ id: `r${i}`, documentName: "not-a-page" }));
      for (let i = 0; i < MAX_SCAN_PAGES - 1; i++) mockQuery.mockResolvedValueOnce(full);
      mockQuery.mockResolvedValueOnce(full.slice(0, SCAN_PAGE));
      expect((await run()).note).toBeUndefined();
    });
  });
});
