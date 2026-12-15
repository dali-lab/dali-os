import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleToggleMeetingTimeEntry } from "~/calendar/lib/calendar-actions/meeting-log.server";

const db = vi.hoisted(() => ({
  scheduledMeeting: { findUnique: vi.fn() },
  meetingException: { findMany: vi.fn() },
}));
const writes = vi.hoisted(() => ({
  upsertTimeEntry: vi.fn(),
  createTimeEntriesSkippingDuplicates: vi.fn(),
  deleteTimeEntriesWhere: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/calendar/lib/time-entry-writes.server", () => writes);
vi.mock("~/calendar/lib/meeting-roster.server", () => ({ resolveMeetingOccurrence: vi.fn() }));
vi.mock("~/calendar/lib/calendar-external.server", () => ({ canActOnMeeting: vi.fn() }));
vi.mock("~/calendar/lib/timesheet-mirror.server", () => ({ removeTimeEntryFromGoogle: vi.fn() }));
vi.mock("~/calendar/lib/time-entries.server", () => ({
  addTimeEntry: vi.fn(),
  deleteTimeEntry: vi.fn(),
  timeEntryResult: vi.fn(),
  updateTimeEntry: vi.fn(),
}));
vi.mock("~/calendar/lib/scheduled-meeting.server", () => ({ trackExternalEventAsMeeting: vi.fn() }));
vi.mock("~/calendar/lib/meeting-artifacts.server", () => ({
  attachMeetingNote: vi.fn(),
  attachMeetingWhiteboard: vi.fn(),
  setMeetingProject: vi.fn(),
}));
vi.mock("~/lib/note-path.server", () => ({ meetingNotePath: vi.fn() }));

const { resolveMeetingOccurrence } = await import("~/calendar/lib/meeting-roster.server");
const { canActOnMeeting } = await import("~/calendar/lib/calendar-external.server");

// Weekly Wednesday standup, 10:00–10:30 Eastern (15:00Z in winter), started
// four weeks before the clicked instance.
const SERIES_START = new Date("2026-11-04T15:00:00.000Z");
const CLICKED_START = new Date("2026-12-02T15:00:00.000Z");
const CLICKED_END = new Date("2026-12-02T15:30:00.000Z");

function meeting(over: Record<string, unknown> = {}) {
  return {
    id: "m1",
    status: "Selected",
    projectId: "p1",
    durationMinutes: 30,
    selectedAt: SERIES_START,
    createdAt: SERIES_START,
    recurrenceRule: "FREQ=WEEKLY",
    externalEventId: null,
    organizerId: "u1",
    participantUserIds: ["u1"],
    scopeType: "Project",
    ...over,
  };
}

const ctx = { userId: "u1", request: new Request("http://x") } as never;
const toggleOn = { meetingId: "m1", onTimesheet: true, occurrence: CLICKED_START.toISOString() } as never;

beforeEach(() => {
  vi.setSystemTime(new Date("2026-12-03T00:00:00.000Z"));
  vi.mocked(canActOnMeeting).mockResolvedValue(true);
  vi.mocked(resolveMeetingOccurrence).mockResolvedValue({
    originalStart: CLICKED_START,
    start: CLICKED_START,
    end: CLICKED_END,
  });
  db.meetingException.findMany.mockResolvedValue([] as never);
  writes.createTimeEntriesSkippingDuplicates.mockResolvedValue([]);
  writes.deleteTimeEntriesWhere.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("handleToggleMeetingTimeEntry on a recurring meeting", () => {
  it("logs every elapsed occurrence of the series alongside the clicked one", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting() as never);

    expect(await handleToggleMeetingTimeEntry(toggleOn, ctx)).toBeNull();

    expect(writes.upsertTimeEntry).toHaveBeenCalledTimes(1);
    expect(writes.createTimeEntriesSkippingDuplicates).toHaveBeenCalledTimes(1);
    const data = writes.createTimeEntriesSkippingDuplicates.mock.calls[0]![0] as {
      occurrenceStart: Date;
      hours: number;
      userId: string;
      source: string;
    }[];
    expect(data.map((d) => d.occurrenceStart.toISOString())).toEqual([
      "2026-11-04T15:00:00.000Z",
      "2026-11-11T15:00:00.000Z",
      "2026-11-18T15:00:00.000Z",
      "2026-11-25T15:00:00.000Z",
    ]);
    for (const row of data) {
      expect(row.hours).toBe(0.5);
      expect(row.userId).toBe("u1");
      expect(row.source).toBe("Meeting");
    }
  });

  it("skips occurrences a cancelled exception removed", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting() as never);
    db.meetingException.findMany.mockResolvedValue([
      { originalStart: new Date("2026-11-18T15:00:00.000Z"), overrideStart: null, overrideDurationMin: null, cancelled: true },
    ] as never);

    await handleToggleMeetingTimeEntry(toggleOn, ctx);

    const data = writes.createTimeEntriesSkippingDuplicates.mock.calls[0]![0] as { occurrenceStart: Date }[];
    expect(data.map((d) => d.occurrenceStart.toISOString())).not.toContain("2026-11-18T15:00:00.000Z");
    expect(data).toHaveLength(3);
  });

  it("does not log occurrences after now and the clicked instance", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting() as never);

    await handleToggleMeetingTimeEntry(toggleOn, ctx);

    const data = writes.createTimeEntriesSkippingDuplicates.mock.calls[0]![0] as { occurrenceStart: Date }[];
    for (const row of data) {
      expect(row.occurrenceStart.getTime()).toBeLessThan(Date.now());
    }
  });

  it("leaves a one-off meeting as a single entry", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ recurrenceRule: null }) as never);

    await handleToggleMeetingTimeEntry(toggleOn, ctx);

    expect(writes.upsertTimeEntry).toHaveBeenCalledTimes(1);
    expect(writes.createTimeEntriesSkippingDuplicates).not.toHaveBeenCalled();
  });

  it("removes only the clicked occurrence when toggled off", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting() as never);

    await handleToggleMeetingTimeEntry(
      { meetingId: "m1", onTimesheet: false, occurrence: CLICKED_START.toISOString() } as never,
      ctx,
    );

    expect(writes.deleteTimeEntriesWhere).toHaveBeenCalledWith({
      scheduledMeetingId: "m1",
      occurrenceStart: CLICKED_START,
      userId: "u1",
    });
    expect(writes.createTimeEntriesSkippingDuplicates).not.toHaveBeenCalled();
  });
});
