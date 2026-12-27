import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/meeting-shares.server", () => ({ syncMeetingShares: vi.fn() }));
vi.mock("~/booking/lib/booking.server", () => ({ syncBookingsToMeeting: vi.fn(async () => {}) }));
vi.mock("~/lib/pages.server", () => ({
  createProjectPage: vi.fn(async () => ({ id: "page-project" })),
  createLabMeetingPage: vi.fn(async () => ({ id: "page-lab" })),
  ensureMeetingNotebook: vi.fn(async () => ({ id: "notebook-1" })),
  createNotebookTab: vi.fn(async () => ({ id: "page-tab" })),
  moveIntoNotebook: vi.fn(),
  trashNotebookIfAbandoned: vi.fn(),
}));
vi.mock("~/drive/lib/drive-receivers.server", () => ({
  resolveFilingFolder: vi.fn(),
  projectSlot: (projectId: string) => ({ processType: "Project", processId: projectId, folderType: "Meetings" }),
  singletonSlot: (processType: string, folderType: string) => ({ processType, processId: processType.toLowerCase(), folderType }),
}));
vi.mock("~/lib/terms", () => ({ termWindows: vi.fn(async () => []) }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(async () => false) }));
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: vi.fn(async () => []) }));
vi.mock("~/calendar/lib/general-calendar", () => ({ isGeneralCalendarEvent: vi.fn(() => true) }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  createGoogleCalendarEvent: vi.fn(),
  patchGoogleCalendarEvent: vi.fn(),
  getGoogleEvent: vi.fn(),
  deleteGoogleCalendarEvent: vi.fn(),
}));
vi.mock("~/drive/lib/page-copy.server", () => ({ copyPageBody: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({ moveItem: vi.fn() }));
vi.mock("~/calendar/lib/notebooks.server", () => {
  class NotebookError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { NotebookError, createNotebook: vi.fn(), loadEditableNotebook: vi.fn() };
});
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: { id: true }, getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/drive-crumbs.server", () => ({ driveFolderCrumbs: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn(async () => []) }));
vi.mock("~/components/doc/schema/configs", () => ({ blocksToPlainText: vi.fn(() => "") }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { cachedTerms } from "~/lib/reference-cache.server";
import { patchGoogleCalendarEvent } from "~/calendar/lib/google-calendar.server";
import { endSeries, previewEndSeries, snoozeEndNotice } from "~/calendar/lib/end-series.server";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

vi.mock("~/lib/reference-cache.server", () => ({ cachedTerms: vi.fn() }));

const mockPrisma = prisma as unknown as {
  scheduledMeeting: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  userCalendarLink: { findUnique: ReturnType<typeof vi.fn> };
};

const TERMS = [
  { code: "26F", startDate: new Date("2026-09-23T00:00:00Z"), endDate: new Date("2026-11-25T00:00:00Z") },
  { code: "27W", startDate: new Date("2027-01-04T00:00:00Z"), endDate: new Date("2027-03-10T00:00:00Z") },
];
const NOW = new Date("2026-12-08T17:00:00Z");
const DEC3 = new Date("2026-12-03T16:00:00Z");

const meeting = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  title: "Core Meeting",
  organizerId: "ada",
  isCoreMeeting: true,
  status: "Confirmed",
  selectedAt: new Date("2026-09-24T15:00:00Z"),
  durationMinutes: 60,
  recurrenceRule: "FREQ=WEEKLY;BYDAY=TH",
  participantUserIds: ["grace", "linus"],
  ownerCalendarEmail: "ada@example.edu",
  externalEventId: "gcal-master",
  organizerCalendarLinkId: "link-1",
  organizerCalendarId: "cal-1",
  googleEventOrigin: "Created",
  exceptions: [],
  notePages: [],
  recordings: [],
  attendance: [],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(cachedTerms).mockResolvedValue(TERMS as never);
  mockPrisma.userCalendarLink = { findUnique: vi.fn().mockResolvedValue({ id: "link-1", enabled: true }) };
  mockPrisma.scheduledMeeting.update.mockResolvedValue({});
  mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting());
});

describe("endSeries", () => {
  it("truncates the rule just before the first meeting after the term and patches Google", async () => {
    const res = await endSeries("m1", "ada", { choice: "term", now: NOW });

    expect(res).toEqual({ ok: true });
    const update = mockPrisma.scheduledMeeting.update.mock.calls[0]![0];
    expect(update.data.recurrenceRule).toBe("FREQ=WEEKLY;BYDAY=TH;UNTIL=20261126T155959Z");
    expect(patchGoogleCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "gcal-master", recurrenceRule: update.data.recurrenceRule }),
    );
  });

  it("ends after today", async () => {
    await endSeries("m1", "ada", { choice: "today", now: NOW });

    const rule = mockPrisma.scheduledMeeting.update.mock.calls[0]![0].data.recurrenceRule;
    expect(rule).toContain("UNTIL=20261210T155959Z");
  });

  it("ends on a chosen date", async () => {
    await endSeries("m1", "ada", { choice: "date", date: "2026-12-17", now: NOW });

    const rule = mockPrisma.scheduledMeeting.update.mock.calls[0]![0].data.recurrenceRule;
    expect(rule).toContain("UNTIL=20261224T155959Z");
  });

  it.each([
    ["notes", { notePages: [{ meetingOccurrenceStart: DEC3 }] }],
    ["a recording", { recordings: [{ occurrenceStart: DEC3 }] }],
    ["attendance", { attendance: [{ occurrenceStart: DEC3 }] }],
  ])("keeps a later meeting that has %s", async (_label, over) => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting(over));

    await endSeries("m1", "ada", { choice: "term", now: NOW });

    const rule = mockPrisma.scheduledMeeting.update.mock.calls[0]![0].data.recurrenceRule;
    expect(rule).toContain("UNTIL=20261210T155959Z");
  });

  it("lets Core end someone else's series", async () => {
    vi.mocked(isCore).mockResolvedValue(true);

    const res = await endSeries("m1", "core-user", { choice: "term", now: NOW });

    expect(res).toEqual({ ok: true });
  });

  it("rejects a member who is neither the organizer nor Core", async () => {
    const res = await endSeries("m1", "grace", { choice: "term", now: NOW });

    expect(res).toMatchObject({ ok: false, status: 403 });
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(patchGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("rejects a meeting that does not repeat", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ recurrenceRule: null }));

    expect(await endSeries("m1", "ada", { choice: "today", now: NOW })).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects a missing or cancelled meeting", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(null);
    expect(await endSeries("m1", "ada", { choice: "today", now: NOW })).toMatchObject({ ok: false, status: 404 });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ status: "Cancelled" }));
    expect(await endSeries("m1", "ada", { choice: "today", now: NOW })).toMatchObject({ ok: false, status: 404 });
  });

  it("rejects a date choice without a valid date", async () => {
    expect(await endSeries("m1", "ada", { choice: "date", now: NOW })).toMatchObject({ ok: false, status: 400 });
    expect(await endSeries("m1", "ada", { choice: "date", date: "soon", now: NOW })).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects an end before the first meeting", async () => {
    const res = await endSeries("m1", "ada", { choice: "date", date: "2026-09-01", now: NOW });

    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
  });

  it("rejects ending a series that already ends by then", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ recurrenceRule: "FREQ=WEEKLY;BYDAY=TH;UNTIL=20261119T235959Z" }),
    );

    const res = await endSeries("m1", "ada", { choice: "term", now: NOW });

    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
  });
});

describe("previewEndSeries", () => {
  it("describes the series and each choice", async () => {
    const res = await previewEndSeries("m1", "ada", { now: NOW });

    expect(res).toMatchObject({
      ok: true,
      preview: {
        title: "Core Meeting",
        repeatLabel: "Weekly on Thursday",
        sinceLabel: "Sep 24",
        guestCount: 3,
        termCode: "26F",
      },
    });
    if (!res.ok) throw new Error("expected ok");
    expect(res.preview.options).toEqual([
      { choice: "term", lastLabel: "Thu, Nov 19", bumpedLabel: null, bumpReason: null, nothingToEnd: false },
      { choice: "today", lastLabel: "Thu, Dec 3", bumpedLabel: null, bumpReason: null, nothingToEnd: false },
    ]);
  });

  it("flags a choice that would cut a meeting with notes", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ notePages: [{ meetingOccurrenceStart: DEC3 }] }));

    const res = await previewEndSeries("m1", "ada", { now: NOW });

    if (!res.ok) throw new Error("expected ok");
    expect(res.preview.options[0]).toMatchObject({ choice: "term", lastLabel: "Thu, Nov 19", bumpedLabel: "Dec 3", bumpReason: "notes" });
  });

  it("adds the date choice when a date is given", async () => {
    const res = await previewEndSeries("m1", "ada", { date: "2026-12-17", now: NOW });

    if (!res.ok) throw new Error("expected ok");
    expect(res.preview.options.map((o) => o.choice)).toEqual(["term", "today", "date"]);
    expect(res.preview.options[2]!.lastLabel).toBe("Thu, Dec 17");
  });

  it("rejects a member who cannot manage the meeting", async () => {
    expect(await previewEndSeries("m1", "grace", { now: NOW })).toMatchObject({ ok: false, status: 403 });
  });
});

describe("snoozeEndNotice", () => {
  it("snoozes to the end of the next term", async () => {
    const res = await snoozeEndNotice("m1", "ada", NOW);

    expect(res).toMatchObject({ ok: true });
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { endNoticeSnoozedUntil: new Date("2027-03-11T04:59:59.000Z") },
    });
  });

  it("rejects a member who cannot manage the meeting", async () => {
    const res = await snoozeEndNotice("m1", "grace", NOW);

    expect(res).toMatchObject({ ok: false, status: 403 });
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
  });
});
