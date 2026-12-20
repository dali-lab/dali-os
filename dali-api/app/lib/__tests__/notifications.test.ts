import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import {
  listMyNotifications,
  listRetiredMeetingPingIds,
  liveMeetingPingClauses,
  NOT_CANCELLED_MEETING,
  annotateRecordPromptFeed,
  STALE_AFTER_EVENTS,
} from "~/lib/notifications.server";

const mockPrisma = prisma as unknown as {
  notification: {
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
  scheduledMeeting: {
    findMany: ReturnType<typeof vi.fn>;
  };
};

// Frozen so the `now` baked into the staleness clauses is reproducible.
const NOW = new Date("2026-09-04T12:00:00.000Z");

// The clause that hides invites whose meeting was Cancelled — every query in
// listMyNotifications must carry it so cancelled invites vanish everywhere.
const NOT_CANCELLED = NOT_CANCELLED_MEETING;
// The staleness hides shared with TASK_WHERE: a "Starting soon" reminder whose
// occurrence has begun, and an un-RSVP'd invite to a one-off that already
// happened. Without these on this path the desktop dock badge keeps counting
// rows the web bell has already dropped.
const LIVE = () => liveMeetingPingClauses(NOW);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  mockPrisma.notification.findMany.mockResolvedValue([]);
  mockPrisma.notification.count.mockResolvedValue(0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("liveMeetingPingClauses", () => {
  it("hides a MeetingReminder once its occurrence start has passed", () => {
    const [reminder] = liveMeetingPingClauses(NOW);
    expect(reminder).toEqual({
      OR: [
        { kind: { not: "MeetingReminder" } },
        { dueAt: { gt: NOW } },
        {
          AND: [
            { dueAt: null },
            {
              OR: [
                { scheduledMeeting: { selectedAt: { gt: NOW } } },
                { scheduledMeeting: { selectedAt: null } },
              ],
            },
          ],
        },
      ],
    });
  });

  it("hides an un-RSVP'd one-off invite whose meeting already happened", () => {
    const [, invite] = liveMeetingPingClauses(NOW);
    expect(invite).toEqual({
      OR: [
        { kind: { not: "MeetingInvite" } },
        { scheduledMeetingId: null },
        { scheduledMeeting: { recurrenceRule: { not: null } } },
        { scheduledMeeting: { selectedAt: null } },
        { scheduledMeeting: { selectedAt: { gt: NOW } } },
      ],
    });
  });

  it("hides an assignment unless it is Active on a Scheduled interview", () => {
    const [, , assignment] = liveMeetingPingClauses(NOW);
    expect(assignment).toEqual({
      OR: [
        { interviewAssignmentId: null },
        { interviewAssignment: { status: "Active", interview: { status: "Scheduled" } } },
      ],
    });
  });
});

describe("liveMeetingPingClauses age limits", () => {
  const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

  it("hides cancellations after 3 days, proposed times after 7, record prompts after 3 hours", () => {
    const [, , , aged] = liveMeetingPingClauses(NOW);
    expect(aged).toEqual({
      NOT: {
        OR: [
          { eventType: "meeting.cancelled", createdAt: { lte: hoursAgo(72) } },
          { eventType: "meeting.time_proposed", createdAt: { lte: hoursAgo(168) } },
          { eventType: "meeting.record_prompt", createdAt: { lte: hoursAgo(3) } },
          { eventType: "meeting.transcript_ready", createdAt: { lte: hoursAgo(168) } },
          { eventType: "meeting.check_in_closed", createdAt: { lte: hoursAgo(168) } },
          { eventType: "meeting.attendance_wrap_up", createdAt: { lte: hoursAgo(48) } },
          { eventType: "meeting.attendance_not_taken", createdAt: { lte: hoursAgo(168) } },
          { eventType: "meeting.marked_absent", createdAt: { lte: hoursAgo(168) } },
          { eventType: "task.status_changed", createdAt: { lte: hoursAgo(168) } },
          { eventType: "blog.reaction", createdAt: { lte: hoursAgo(168) } },
          { eventType: "gallery.reaction", createdAt: { lte: hoursAgo(168) } },
        ],
      },
    });
  });

  it("only covers event types that set staleAfterMs", () => {
    expect(STALE_AFTER_EVENTS.map(([t]) => t).sort()).toEqual([
      "blog.reaction",
      "gallery.reaction",
      "meeting.attendance_not_taken",
      "meeting.attendance_wrap_up",
      "meeting.cancelled",
      "meeting.check_in_closed",
      "meeting.marked_absent",
      "meeting.record_prompt",
      "meeting.time_proposed",
      "meeting.transcript_ready",
      "task.status_changed",
    ]);
  });
});

describe("listMyNotifications", () => {
  it("excludes cancelled-meeting invites and stale pings from the default feed", async () => {
    await listMyNotifications("user-1");
    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith({
      where: {
        recipientUserId: "user-1",
        AND: [
          NOT_CANCELLED,
          { OR: [{ readAt: { not: null } }, { AND: LIVE() }] },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  });

  it("keeps a read row in the feed even once it has gone stale", async () => {
    await listMyNotifications("user-1");
    const { where } = mockPrisma.notification.findMany.mock.calls[0][0];
    // The staleness branch is OR'd with "already read", so the desktop app
    // still sees readAt on these rows and can retire its delivered banners.
    expect(where.AND[1].OR[0]).toEqual({ readAt: { not: null } });
  });

  it("keeps the cancelled and staleness filters on the unread count too", async () => {
    await listMyNotifications("user-1");
    expect(mockPrisma.notification.count).toHaveBeenCalledWith({
      where: {
        recipientUserId: "user-1",
        readAt: null,
        AND: [NOT_CANCELLED, ...LIVE()],
      },
    });
  });

  it("combines onlyUnread with the cancelled and staleness filters", async () => {
    await listMyNotifications("user-1", { onlyUnread: true });
    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith({
      where: {
        recipientUserId: "user-1",
        readAt: null,
        AND: [
          NOT_CANCELLED,
          { OR: [{ readAt: { not: null } }, { AND: LIVE() }] },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  });
});

describe("listRetiredMeetingPingIds", () => {
  // The stale-unread rows the feed hides: the second query re-asks for the
  // candidates through the live clauses, so whatever it omits is what the feed
  // dropped — that difference is what the desktop shell retires.
  it("returns the candidates the live clauses drop", async () => {
    mockPrisma.notification.findMany
      .mockResolvedValueOnce([{ id: "past-reminder" }, { id: "live-invite" }])
      .mockResolvedValueOnce([{ id: "live-invite" }]);

    expect(await listRetiredMeetingPingIds("user-1")).toEqual(["past-reminder"]);

    const [candidates, live] = mockPrisma.notification.findMany.mock.calls;
    // Candidates: unread, meeting- or interview-backed, within the lookback window.
    expect(candidates[0].where).toEqual({
      recipientUserId: "user-1",
      readAt: null,
      OR: [
        { scheduledMeetingId: { not: null } },
        { interviewAssignmentId: { not: null } },
        {
          eventType: {
            in: [
              "meeting.cancelled",
              "meeting.time_proposed",
              "meeting.record_prompt",
              "meeting.transcript_ready",
              "meeting.check_in_closed",
              "meeting.attendance_wrap_up",
              "meeting.attendance_not_taken",
              "meeting.marked_absent",
              "task.status_changed",
              "blog.reaction",
              "gallery.reaction",
            ],
          },
        },
      ],
      createdAt: { gte: new Date(NOW.getTime() - 30 * 24 * 3_600_000) },
    });
    expect(live[0].where).toEqual({
      id: { in: ["past-reminder", "live-invite"] },
      AND: [NOT_CANCELLED, ...LIVE()],
    });
  });

  it("returns nothing — and skips the second query — with no candidates", async () => {
    mockPrisma.notification.findMany.mockResolvedValueOnce([]);
    expect(await listRetiredMeetingPingIds("user-1")).toEqual([]);
    expect(mockPrisma.notification.findMany).toHaveBeenCalledTimes(1);
  });

  it("returns nothing when every candidate is still live", async () => {
    mockPrisma.notification.findMany
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }])
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }]);
    expect(await listRetiredMeetingPingIds("user-1")).toEqual([]);
  });
});

describe("annotateRecordPromptFeed", () => {
  const OCCURRENCE = new Date("2026-09-04T13:00:00.000Z");

  it("attaches the occurrence's note and video-link state for a record_prompt row", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      {
        id: "m1",
        meetingUrl: "https://meet.example/x",
        notePages: [{ id: "note1", meetingOccurrenceStart: OCCURRENCE }],
      },
    ]);
    const [item] = await annotateRecordPromptFeed([
      { eventType: "meeting.record_prompt", scheduledMeetingId: "m1", occurrenceStart: OCCURRENCE },
    ]);
    expect(item.recordPrompt).toEqual({
      scheduledMeetingId: "m1",
      occurrenceStart: OCCURRENCE.toISOString(),
      notePageId: "note1",
      hasVideoLink: true,
    });
  });

  it("returns notePageId: null when the occurrence has no note tab yet", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      { id: "m1", meetingUrl: null, notePages: [] },
    ]);
    const [item] = await annotateRecordPromptFeed([
      { eventType: "meeting.record_prompt", scheduledMeetingId: "m1", occurrenceStart: OCCURRENCE },
    ]);
    expect(item.recordPrompt).toEqual({
      scheduledMeetingId: "m1",
      occurrenceStart: OCCURRENCE.toISOString(),
      notePageId: null,
      hasVideoLink: false,
    });
  });

  it("leaves every other event type's recordPrompt null and skips the query entirely", async () => {
    const [item] = await annotateRecordPromptFeed([
      { eventType: "meeting.reminder", scheduledMeetingId: "m1", occurrenceStart: OCCURRENCE },
    ]);
    expect(item.recordPrompt).toBeNull();
    expect(mockPrisma.scheduledMeeting.findMany).not.toHaveBeenCalled();
  });
});
