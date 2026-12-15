import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ reconcileBeforeSend: vi.fn(async () => false) }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({ isGoogleEventCancelled: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { isGoogleEventCancelled } from "~/calendar/lib/google-calendar.server";
import { reconcileBeforeSend } from "~/calendar/lib/google-reconcile.server";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { runMeetingRecordPrompts } from "~/jobs/meeting-record-prompts.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;
const mockReconcile = reconcileBeforeSend as unknown as ReturnType<typeof vi.fn>;
const mockIsGoogleEventCancelled = isGoogleEventCancelled as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-07-15T15:00:00Z");
const IN_30_SEC = new Date(NOW.getTime() + 30_000);

function meeting(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    title: "Standup",
    organizerId: "org",
    selectedAt: IN_30_SEC,
    durationMinutes: 30,
    recurrenceRule: null,
    exceptions: [],
    meetingType: "Team",
    meetingUrl: null,
    externalEventId: null,
    organizerCalendarLinkId: null,
    organizerCalendarId: null,
    notePages: [{ id: "note1", meetingOccurrenceStart: IN_30_SEC }],
    project: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting()]);
  mockPrisma.meetingRecording.findFirst.mockResolvedValue(null);
  mockPrisma.meetingReminderLog = {
    create: vi.fn().mockResolvedValue({}),
    count: vi.fn().mockResolvedValue(1),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  } as never;
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockReconcile.mockResolvedValue(false);
  mockNotify.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
  mockIsGoogleEventCancelled.mockResolvedValue(false);
});

describe("runMeetingRecordPrompts", () => {
  it("queries only Confirmed, not-opted-out meetings", async () => {
    await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
    expect(mockPrisma.scheduledMeeting.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "Confirmed",
          recordPrompt: true,
        }),
      }),
    );
  });

  it("notifies the organizer only, never participants", async () => {
    const result = await runMeetingRecordPrompts({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 1 },
    });

    expect(result.items).toBe(1);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "meeting.record_prompt",
        recipients: [{ userId: "org" }],
        message: expect.objectContaining({
          vars: { itemTitle: "Standup" },
          scheduledMeetingId: "m1",
          occurrenceStart: IN_30_SEC,
          dedupKey: `meeting.RecordPrompt:m1:${IN_30_SEC.toISOString()}`,
        }),
      }),
    );
    expect(mockPrisma.meetingReminderLog.create).toHaveBeenCalledWith({
      data: {
        scheduledMeetingId: "m1",
        occurrenceStart: IN_30_SEC,
        userId: "org",
        kind: "RecordPrompt",
      },
    });
  });

  it("links to the occurrence's note tab with ?record=1 when one exists", async () => {
    await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.objectContaining({ link: "/documents/note1?record=1" }) }),
    );
  });

  it("falls back to the meeting page when the occurrence has no note tab yet", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting({ notePages: [] })]);
    await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.objectContaining({
          link: meetingOccurrenceHref("m1", IN_30_SEC.toISOString()),
        }),
      }),
    );
  });

  it("skips a meeting whose project disabled recording", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ project: { recordingPolicy: "Disabled" } }),
    ]);
    const result = await runMeetingRecordPrompts({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 1 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips a meeting that has no type and no note to record into", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ meetingType: null, notePages: [] }),
    ]);
    const result = await runMeetingRecordPrompts({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 1 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips an occurrence that already has a non-Failed recording", async () => {
    mockPrisma.meetingRecording.findFirst.mockResolvedValue({ id: "rec1" });
    const result = await runMeetingRecordPrompts({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 1 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockPrisma.meetingRecording.findFirst).toHaveBeenCalledWith({
      where: {
        scheduledMeetingId: "m1",
        occurrenceStart: IN_30_SEC,
        status: { notIn: ["Failed"] },
      },
      select: { id: true },
    });
  });

  it("is idempotent on a second tick (P2002 on the reminder log)", async () => {
    mockPrisma.meetingReminderLog.create.mockRejectedValue(
      Object.assign(new Error("unique"), { code: "P2002" }),
    );
    const result = await runMeetingRecordPrompts({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 1 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("ignores occurrences outside the configured lead window", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ selectedAt: new Date(NOW.getTime() + 5 * 60_000) }),
    ]);
    const result = await runMeetingRecordPrompts({
      now: NOW,
      lastSuccessAt: null,
      settings: { leadMinutes: 1 },
    });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("skips an occurrence cancelled in DALI OS", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({
        recurrenceRule: "FREQ=DAILY",
        exceptions: [{ originalStart: IN_30_SEC, overrideStart: null, overrideDurationMin: null, cancelled: true }],
      }),
    ]);
    const result = await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  describe("a meeting backed by a Google event", () => {
    const googleBacked = (overrides: Record<string, unknown> = {}) =>
      meeting({
        externalEventId: "gev1",
        organizerCalendarLinkId: "link1",
        organizerCalendarId: "cal1",
        ...overrides,
      });

    it("skips the prompt when the event was cancelled on Google", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked()]);
      mockIsGoogleEventCancelled.mockResolvedValue(true);

      const result = await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });

      expect(mockIsGoogleEventCancelled).toHaveBeenCalledWith({ linkId: "link1", calendarId: "cal1", eventId: "gev1" });
      expect(result.items).toBe(0);
      expect(mockNotify).not.toHaveBeenCalled();
      expect(mockPrisma.meetingReminderLog.create).not.toHaveBeenCalled();
    });

    it("checks the occurrence's own Google instance for a recurring meeting", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked({ recurrenceRule: "FREQ=DAILY" })]);
      mockIsGoogleEventCancelled.mockResolvedValue(true);

      await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });

      expect(mockIsGoogleEventCancelled).toHaveBeenCalledWith({
        linkId: "link1",
        calendarId: "cal1",
        eventId: "gev1_20260715T150030Z",
      });
      expect(mockNotify).not.toHaveBeenCalled();
    });

    it("uses the primary calendar when the meeting stores none", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked({ organizerCalendarId: null })]);

      await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });

      expect(mockIsGoogleEventCancelled).toHaveBeenCalledWith({ linkId: "link1", calendarId: undefined, eventId: "gev1" });
    });

    it("prompts when the event is still on Google", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked()]);

      const result = await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });

      expect(result.items).toBe(1);
      expect(mockNotify).toHaveBeenCalledTimes(1);
    });

    it("reads Google before prompting when the prompt is unclaimed, and drops it if the occurrence moved away", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked()]);
      mockPrisma.meetingReminderLog.count.mockResolvedValue(0);
      mockReconcile.mockResolvedValue(true);
      mockPrisma.scheduledMeeting.findUnique = vi.fn().mockResolvedValue({
        status: "Confirmed",
        selectedAt: IN_30_SEC,
        durationMinutes: 30,
        recurrenceRule: null,
        exceptions: [{ originalStart: IN_30_SEC, overrideStart: new Date(IN_30_SEC.getTime() + 86_400_000), overrideDurationMin: null, cancelled: false }],
      });

      const result = await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });

      expect(mockReconcile).toHaveBeenCalledWith("m1", true);
      expect(result.items).toBe(0);
      expect(mockNotify).not.toHaveBeenCalled();
    });

    it("drops the prompt when the refreshed meeting is cancelled", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked()]);
      mockPrisma.meetingReminderLog.count.mockResolvedValue(0);
      mockReconcile.mockResolvedValue(true);
      mockPrisma.scheduledMeeting.findUnique = vi.fn().mockResolvedValue({ status: "Cancelled" });
      expect((await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } })).items).toBe(0);
    });

    it("prompts on database state when Google could not be read", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked()]);
      mockPrisma.meetingReminderLog.count.mockResolvedValue(0);
      mockReconcile.mockResolvedValue(false);
      expect((await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } })).items).toBe(1);
    });

    it("does not read Google when the prompt was already claimed or the meeting is not Google-backed", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked()]);
      mockPrisma.meetingReminderLog.count.mockResolvedValue(1);
      await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting()]);
      await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
      expect(mockReconcile).not.toHaveBeenCalled();
    });

    it("still prompts when Google can't be reached", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([googleBacked()]);
      mockIsGoogleEventCancelled.mockRejectedValue(new Error("Google is down"));

      const result = await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });

      expect(result.items).toBe(1);
      log.mockRestore();
    });
  });

  it("does not ask Google about a meeting with no Google event", async () => {
    await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
    expect(mockIsGoogleEventCancelled).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it("does not ask Google about an occurrence that already has a recording", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting({ externalEventId: "gev1", organizerCalendarLinkId: "link1" }),
    ]);
    mockPrisma.meetingRecording.findFirst.mockResolvedValue({ id: "rec1" });
    await runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });
    expect(mockIsGoogleEventCancelled).not.toHaveBeenCalled();
  });

  describe("failures", () => {
    const run = () => runMeetingRecordPrompts({ now: NOW, lastSuccessAt: null, settings: { leadMinutes: 1 } });

    it("releases the claim and counts a failed send so the next run retries it", async () => {
      mockNotify.mockRejectedValue(new Error("outbox down"));
      const result = await run();
      expect(result).toMatchObject({ items: 0, failed: 1 });
      expect(result.errors).toEqual([`record prompt m1/${IN_30_SEC.toISOString()}/org: outbox down`]);
      expect(mockPrisma.meetingReminderLog.deleteMany).toHaveBeenCalledExactlyOnceWith({
        where: { scheduledMeetingId: "m1", occurrenceStart: IN_30_SEC, userId: "org", kind: "RecordPrompt" },
      });
    });

    it("keeps going after a failed prompt", async () => {
      mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting(), meeting({ id: "m2" })]);
      mockNotify.mockRejectedValueOnce(new Error("outbox down"));
      expect(await run()).toMatchObject({ items: 1, failed: 1 });
    });

    it("does not count a prompt that reached no channel", async () => {
      mockNotify.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });
      expect(await run()).toMatchObject({ items: 0, failed: 0 });
      expect(mockPrisma.meetingReminderLog.deleteMany).not.toHaveBeenCalled();
    });
  });
});
