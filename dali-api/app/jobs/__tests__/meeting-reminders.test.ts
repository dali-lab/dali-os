import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ reconcileBeforeSend: vi.fn(async () => false) }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { reconcileBeforeSend } from "~/calendar/lib/google-reconcile.server";
import { runMeetingReminders } from "~/jobs/meeting-reminders.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockReconcile = reconcileBeforeSend as unknown as ReturnType<typeof vi.fn>;
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-07-15T15:00:00Z");
const IN_10_MIN = new Date(NOW.getTime() + 10 * 60_000);

function meeting(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    title: "Design sync",
    organizerId: "org",
    participantUserIds: ["u1", "u2"],
    optionalUserIds: [] as string[],
    selectedAt: IN_10_MIN,
    durationMinutes: 30,
    recurrenceRule: null,
    exceptions: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting()]);
  mockPrisma.notification.findMany.mockResolvedValue([]); // no Declined RSVPs
  mockPrisma.user.findMany.mockResolvedValue([]); // recipient-timezone lookup
  mockPrisma.meetingReminderLog = {
    create: vi.fn().mockResolvedValue({}),
    count: vi.fn().mockResolvedValue(0),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  } as never;
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockReconcile.mockResolvedValue(false);
  mockNotify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
});

describe("runMeetingReminders", () => {
  describe("a meeting backed by a Google event", () => {
    const google = () => meeting({ externalEventId: "gev1" });

    it("reads Google first when someone has not been reminded, then reminds from the refreshed times", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([google()]);
      mockReconcile.mockResolvedValue(true);
      const moved = new Date(IN_10_MIN.getTime() + 2 * 60_000);
      mockPrisma.scheduledMeeting.findUnique = vi.fn().mockResolvedValue({
        status: "Confirmed",
        selectedAt: IN_10_MIN,
        durationMinutes: 30,
        recurrenceRule: null,
        exceptions: [{ originalStart: IN_10_MIN, overrideStart: moved, overrideDurationMin: null, cancelled: false }],
      });

      const result = await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });

      expect(mockReconcile).toHaveBeenCalledWith("m1", true);
      expect(result.items).toBe(3);
      expect(mockNotify.mock.calls[0]![0].message.dueAt).toEqual(moved);
    });

    it("sends nothing when Google says the occurrence is cancelled", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([google()]);
      mockReconcile.mockResolvedValue(true);
      mockPrisma.scheduledMeeting.findUnique = vi.fn().mockResolvedValue({
        status: "Confirmed",
        selectedAt: IN_10_MIN,
        durationMinutes: 30,
        recurrenceRule: null,
        exceptions: [{ originalStart: IN_10_MIN, overrideStart: null, overrideDurationMin: null, cancelled: true }],
      });
      expect((await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } })).items).toBe(0);

      mockPrisma.scheduledMeeting.findUnique = vi.fn().mockResolvedValue({ status: "Cancelled" });
      expect((await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } })).items).toBe(0);
    });

    it("reminds on database state when Google is unreachable", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([google()]);
      mockReconcile.mockResolvedValue(false);
      expect((await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } })).items).toBe(3);
    });

    it("does not read Google when everyone was already reminded or the meeting has no Google event", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([google()]);
      mockPrisma.meetingReminderLog.count.mockResolvedValue(3);
      await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting()]);
      mockPrisma.meetingReminderLog.count.mockResolvedValue(0);
      await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });
      expect(mockReconcile).not.toHaveBeenCalled();
    });
  });

  it("reminds organizer and participants for an occurrence starting within 15 minutes", async () => {
    const result = await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });

    expect(result.items).toBe(3);
    expect(mockPrisma.meetingReminderLog.create).toHaveBeenCalledTimes(3);
    expect(mockPrisma.meetingReminderLog.create).toHaveBeenCalledWith({
      data: { scheduledMeetingId: "m1", occurrenceStart: IN_10_MIN, userId: "org", kind: "Reminder" },
    });
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "meeting.reminder",
        message: expect.objectContaining({
          kind: "MeetingReminder",
          vars: expect.objectContaining({ itemTitle: "Design sync" }),
          scheduledMeetingId: "m1",
          dueAt: IN_10_MIN,
          dedupKey: `meeting.Reminder:m1:${IN_10_MIN.toISOString()}`,
        }),
      }),
    );
  });

  it("scans only meetings that can occur in the look-ahead band, ordered, without a fixed row cap", async () => {
    await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });

    const scan = mockPrisma.scheduledMeeting.findMany.mock.calls[0]![0];
    expect(scan).toMatchObject({
      where: { status: "Confirmed", OR: expect.any(Array) },
      orderBy: { id: "asc" },
    });
    expect(scan).not.toHaveProperty("take", 500);
    expect(scan.where.OR[1]).toEqual({
      recurrenceRule: { not: null },
      selectedAt: { not: null, lte: new Date(NOW.getTime() + 16 * 3_600_000) },
    });
  });

  it("never loads a series whose rule ended before the band", async () => {
    mockPrisma.scheduledMeeting.findMany
      .mockResolvedValueOnce([{ id: "old", recurrenceRule: "FREQ=WEEKLY;UNTIL=20260101T045959Z" }])
      .mockResolvedValue([]);

    const result = await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });

    expect(result.items).toBe(0);
    expect(mockPrisma.scheduledMeeting.findMany).toHaveBeenCalledTimes(1);
  });

  it("ignores meetings starting beyond the lead window or already started", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ id: "far", selectedAt: new Date(NOW.getTime() + 60 * 60_000) }),
      meeting({ id: "past", selectedAt: new Date(NOW.getTime() - 5 * 60_000) }),
    ]);
    const result = await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips a cancelled occurrence via MeetingException", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({
        exceptions: [
          {
            originalStart: IN_10_MIN,
            overrideStart: null,
            overrideDurationMin: null,
            cancelled: true,
          },
        ],
      }),
    ]);
    const result = await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });
    expect(result.items).toBe(0);
  });

  it("keys the log on the ORIGINAL start when an override retimes the occurrence", async () => {
    const original = new Date(NOW.getTime() + 3 * 3_600_000); // 3h out
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({
        selectedAt: original,
        exceptions: [
          {
            originalStart: original,
            overrideStart: IN_10_MIN, // moved into the lead window
            overrideDurationMin: null,
            cancelled: false,
          },
        ],
      }),
    ]);
    await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });
    expect(mockPrisma.meetingReminderLog.create).toHaveBeenCalledWith({
      data: { scheduledMeetingId: "m1", occurrenceStart: original, userId: "org", kind: "Reminder" },
    });
  });

  it("treats a P2002 unique violation as already-sent and does not notify", async () => {
    mockPrisma.meetingReminderLog.create.mockRejectedValue(
      Object.assign(new Error("unique"), { code: "P2002" }),
    );
    const result = await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("dedupes the organizer when they are also a participant", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ participantUserIds: ["org", "u1"] }),
    ]);
    const result = await runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });
    expect(result.items).toBe(2);
  });

  it("skips optional guests and offers everyone else but the organizer a Can’t make it link", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting({ optionalUserIds: ["u2"] })]);

    await runMeetingReminders({ now: NOW, settings: { leadMinutes: 15 } } as never);

    const byUser = new Map(mockNotify.mock.calls.map((c) => [c[0].recipients[0].userId, c[0].message]));
    expect([...byUser.keys()].sort()).toEqual(["org", "u1"]);
    expect(byUser.get("u1").secondaryLink).toEqual({
      label: "Can’t make it",
      href: `/calendar/meeting/m1?occurrence=${encodeURIComponent(IN_10_MIN.toISOString())}`,
    });
    expect(byUser.get("org")).not.toHaveProperty("secondaryLink");
  });

  it("skips recipients who declined the invite", async () => {
    mockPrisma.notification.findMany.mockResolvedValue([{ recipientUserId: "u1" }]);
    const result = await runMeetingReminders({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 15 },
    });
    expect(mockPrisma.notification.findMany).toHaveBeenCalledWith({
      where: { scheduledMeetingId: "m1", rsvp: "Declined" },
      select: { recipientUserId: true },
    });
    // org + u2 reminded; u1 (declined) skipped.
    expect(result.items).toBe(2);
    const remindedIds = mockNotify.mock.calls.map(
      (c) => c[0].recipients[0].userId,
    );
    expect(remindedIds.sort()).toEqual(["org", "u2"]);
  });

  it("honors a configured lead time", async () => {
    // Starts in 50 minutes: outside the default 15-min lead, inside a 60-min one.
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ selectedAt: new Date(NOW.getTime() + 50 * 60_000) }),
    ]);
    let result = await runMeetingReminders({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 15 },
    });
    expect(result.items).toBe(0);

    result = await runMeetingReminders({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 60 },
    });
    expect(result.items).toBe(3);
  });

  describe("failures", () => {
    const run = () => runMeetingReminders({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 15 } });

    it("releases the claim and counts a failed send so the next run retries it", async () => {
      mockNotify.mockRejectedValueOnce(new Error("outbox down"));
      const result = await run();
      expect(result.items).toBe(2);
      expect(result.failed).toBe(1);
      expect(result.errors).toEqual([`reminder m1/${IN_10_MIN.toISOString()}/org: outbox down`]);
      expect(mockPrisma.meetingReminderLog.deleteMany).toHaveBeenCalledExactlyOnceWith({
        where: { scheduledMeetingId: "m1", occurrenceStart: IN_10_MIN, userId: "org", kind: "Reminder" },
      });
    });

    it("sends a released reminder on the next run", async () => {
      mockNotify.mockRejectedValueOnce(new Error("outbox down"));
      await run();
      const claimed = new Set<string>();
      mockPrisma.meetingReminderLog.create.mockImplementation(async ({ data }: { data: { userId: string } }) => {
        if (claimed.has(data.userId)) throw Object.assign(new Error("unique"), { code: "P2002" });
        claimed.add(data.userId);
      });
      claimed.add("u1").add("u2");
      mockNotify.mockClear();
      const retry = await run();
      expect(retry.items).toBe(1);
      expect(mockNotify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ recipients: [{ userId: "org" }] }));
    });

    it("reports zero items when every send fails", async () => {
      mockNotify.mockRejectedValue(new Error("down"));
      expect(await run()).toMatchObject({ items: 0, failed: 3 });
    });

    it("does not count a reminder that reached no channel", async () => {
      mockNotify.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });
      const result = await run();
      expect(result).toMatchObject({ items: 0, failed: 0 });
      expect(mockPrisma.meetingReminderLog.deleteMany).not.toHaveBeenCalled();
    });

    it("notes when the per-run cap cut work short", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
        meeting({ participantUserIds: Array.from({ length: 250 }, (_, i) => `p${i}`) }),
      ]);
      const result = await run();
      expect(result.items).toBe(200);
      expect(result.note).toBe("stopped at 200 reminders, the rest go next run");
    });
  });
});
