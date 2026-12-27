import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("~/calendar/lib/simple-filing.server", () => ({ simpleFilingEnabled: vi.fn(async () => false) }));

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/meeting-shares.server", () => ({ syncMeetingShares: vi.fn() }));
vi.mock("~/booking/lib/booking.server", () => ({ syncBookingsToMeeting: vi.fn(async () => {}) }));
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ readBeforeWrite: vi.fn(async () => {}), recordPushedSnapshot: vi.fn(async () => {}), markPushPending: vi.fn(async () => {}) }));
vi.mock("~/calendar/lib/tracked-edit.server", () => ({ trackedBlockedMessage: vi.fn(async () => "BLOCKED") }));
vi.mock("~/calendar/lib/tracked-edit-write.server", () => ({ updateTrackedMeeting: vi.fn(), cancelTrackedMeeting: vi.fn() }));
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
  ensureLabMeetingsReceiver: vi.fn(),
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
vi.mock("~/calendar/lib/google-event-reads.server", () => ({ readEventForLink: vi.fn() }));
vi.mock("~/calendar/lib/google-reconcile-apply.server", () => ({ createContinuationRow: vi.fn(), meetingSelect: {} }));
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
  return { NotebookError, createNotebook: vi.fn(), loadEditableNotebook: vi.fn(), loadShareableNotebook: vi.fn() };
});
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: { id: true }, getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/drive-crumbs.server", () => ({ driveFolderCrumbs: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn(async () => []) }));
vi.mock("~/components/doc/schema/configs", () => ({ blocksToPlainText: vi.fn(() => "") }));

import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { driveFolderCrumbs } from "~/drive/lib/drive-crumbs.server";
import { notify } from "~/lib/notify.server";
import { isCore } from "~/lib/roles";
import { resolveFilingFolder, ensureLabMeetingsReceiver } from "~/drive/lib/drive-receivers.server";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";
import { resolveGroupMembers } from "~/lib/groups.server";
import {
  createProjectPage,
  createLabMeetingPage,
  ensureMeetingNotebook,
  createNotebookTab,
  moveIntoNotebook,
  trashNotebookIfAbandoned,
} from "~/lib/pages.server";
import {
  createGoogleCalendarEvent,
  patchGoogleCalendarEvent,
  getGoogleEvent,
  deleteGoogleCalendarEvent,
} from "~/calendar/lib/google-calendar.server";
import { copyPageBody } from "~/drive/lib/page-copy.server";
import { moveItem } from "~/drive/lib/drive-items.server";
import { NotebookError, createNotebook, loadEditableNotebook, loadShareableNotebook } from "~/calendar/lib/notebooks.server";
import { markPushPending, readBeforeWrite, recordPushedSnapshot } from "~/calendar/lib/google-reconcile.server";
import { syncMeetingShares } from "~/calendar/lib/meeting-shares.server";
import { syncBookingsToMeeting } from "~/booking/lib/booking.server";
import { cancelTrackedMeeting, updateTrackedMeeting } from "~/calendar/lib/tracked-edit-write.server";
import { readDocAsBlocks } from "~/collab/read";
import { blocksToPlainText } from "~/components/doc/schema/configs";
import {
  cancelScheduledMeeting,
  createScheduledMeeting,
  trackExternalEventAsMeeting,
  updateScheduledMeeting,
} from "~/calendar/lib/scheduled-meeting.server";
import { isGeneralCalendarEvent } from "~/calendar/lib/general-calendar";
import { readEventForLink, type GoogleEventView } from "~/calendar/lib/google-event-reads.server";
import { createContinuationRow } from "~/calendar/lib/google-reconcile-apply.server";

const mockPrisma = prisma as unknown as {
  scheduledMeeting: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
};
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  (prisma as unknown as { meetingException: unknown }).meetingException = {
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn().mockResolvedValue(null),
    findFirst: vi.fn().mockResolvedValue(null),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    upsert: vi.fn().mockResolvedValue({}),
  };
  // clearAllMocks keeps implementations, so a prior test's mockResolvedValue on
  // isCore would leak. Reset to the factory default; tests opt into Core.
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(simpleFilingEnabled).mockResolvedValue(false);
  vi.mocked(prisma.project.findFirst).mockResolvedValue({ id: "proj-7", name: "Cortex" } as never);
  vi.mocked(resolveFilingFolder).mockImplementation(async (slot) => ({
    folderId:
      slot.processType === "Project" ? "folder-project" : slot.processType === "Core" ? "folder-core" : "folder-lab-notes",
    viaReceiver: true,
  }));
  // What a note's notebook is keyed on (see meeting-notebook.ts).
  vi.mocked(prisma.scheduledMeeting.findUniqueOrThrow).mockResolvedValue({
    title: "Sync",
    isCoreMeeting: false,
    scopeType: "UserList",
    scopeId: null,
    organizerId: "org-1",
    participantUserIds: ["u2"],
    guestEmails: [],
  } as never);
});

const findFolder = (row: unknown) => vi.mocked(prisma.page.findUnique).mockResolvedValue(row as never);

describe("cancelScheduledMeeting", () => {
  it("flips a meeting to Cancelled and notifies participants (not the actor)", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: ["org-1", "u2", "u3"],
    });
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});

    const res = await cancelScheduledMeeting("m1", "org-1");

    expect(res).toEqual({ ok: true, alreadyCancelled: false });
    expect(syncBookingsToMeeting).toHaveBeenCalledWith("m1", "org-1");
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { status: "Cancelled", cancelReason: "CancelledInDali" },
    });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    const call = mockNotify.mock.calls[0][0];
    expect(call.eventType).toBe("meeting.cancelled");
    expect(call.message.copyKey).toBe("meeting.cancelled.series");
    expect(call.message.vars).toEqual({ itemTitle: "Sprint sync" });
    // Not stamped: surfaces hide rows whose meeting is Cancelled.
    expect(call.message.scheduledMeetingId).toBeUndefined();
    expect(call.recipients).toEqual([
      { userId: "u2", ics: null },
      { userId: "u3", ics: null },
    ]);
  });

  it("withdraws pending can't-make-it requests on the cancelled meeting", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: ["u2"],
    });
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});

    await cancelScheduledMeeting("m1", "org-1");

    expect(prisma.meetingExcuseRequest.updateMany).toHaveBeenCalledWith({
      where: { scheduledMeetingId: "m1", state: "Pending" },
      data: { state: "Withdrawn" },
    });
  });

  it("attaches a per-recipient CANCEL ics when the invite ICS was ours", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: ["u2"],
      selectedAt: new Date("2026-07-20T15:00:00Z"),
      durationMinutes: 30,
      recurrenceRule: null,
      ownerCalendarEmail: "org@dali.dartmouth.edu",
      externalEventId: null,
    });
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
    (
      prisma as unknown as { user: { findMany: ReturnType<typeof vi.fn> } }
    ).user.findMany.mockResolvedValue([
      {
        id: "u2",
        firstName: "Ada",
        lastName: "L",
        daliEmail: "ada@dali.dartmouth.edu",
        dartmouthEmail: null,
      },
    ]);

    await cancelScheduledMeeting("m1", "org-1");

    const recipient = mockNotify.mock.calls[0][0].recipients[0];
    expect(recipient.userId).toBe("u2");
    expect(recipient.ics).toContain("METHOD:CANCEL");
    expect(recipient.ics).toContain("UID:meeting-m1@dali.dartmouth.edu");
  });

  it("skips the CANCEL ics for Google-managed meetings", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: ["u2"],
      selectedAt: new Date("2026-07-20T15:00:00Z"),
      durationMinutes: 30,
      recurrenceRule: null,
      ownerCalendarEmail: "org@dali.dartmouth.edu",
      externalEventId: "gcal-123",
    });
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});

    await cancelScheduledMeeting("m1", "org-1");

    expect(mockNotify.mock.calls[0][0].recipients[0].ics).toBeNull();
  });

  it("still cancels when the notify fan-out fails", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: ["u2"],
    });
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
    mockNotify.mockRejectedValue(new Error("smtp down"));

    const res = await cancelScheduledMeeting("m1", "org-1");

    expect(res).toEqual({ ok: true, alreadyCancelled: false });
  });

  it("forbids non-organizers", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: [],
    });

    const res = await cancelScheduledMeeting("m1", "someone-else");

    expect(res).toEqual({ ok: false, error: "Only the organizer can cancel", status: 403 });
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("404s a missing meeting", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(null);

    const res = await cancelScheduledMeeting("nope", "org-1");

    expect(res).toEqual({ ok: false, error: "Not found", status: 404 });
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
  });

  it("lets Core cancel someone else's meeting with allowCore (the Attendance-tab gate)", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: [],
    });
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
    vi.mocked(isCore).mockResolvedValue(true);

    const res = await cancelScheduledMeeting("m1", "core-9", { allowCore: true });

    expect(res).toEqual({ ok: true, alreadyCancelled: false });
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { status: "Cancelled", cancelReason: "CancelledInDali" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.cancelled",
      entityId: "m1",
      actor: { kind: "member", userId: "core-9" },
      data: { scope: "all" },
    });
  });

  it("is idempotent — re-cancelling does not write or notify again", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Cancelled",
      title: "Sprint sync",
      participantUserIds: ["u2"],
    });

    const res = await cancelScheduledMeeting("m1", "org-1");

    expect(res).toEqual({ ok: true, alreadyCancelled: true });
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(syncBookingsToMeeting).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("scope=all deletes the Google event when externalEventId is set", async () => {
    const mockDelete = vi.mocked(deleteGoogleCalendarEvent);
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Sprint sync",
      participantUserIds: [],
      externalEventId: "gcal-evt-1",
      organizerCalendarLinkId: "link-1",
      organizerCalendarId: "cal-1",
      selectedAt: null,
      durationMinutes: 30,
      recurrenceRule: null,
      ownerCalendarEmail: "org@dali.dartmouth.edu",
    });
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
    const mockLink = prisma as unknown as { userCalendarLink: { findUnique: ReturnType<typeof vi.fn> } };
    mockLink.userCalendarLink = { findUnique: vi.fn().mockResolvedValue({ id: "link-1", enabled: true }) };

    const res = await cancelScheduledMeeting("m1", "org-1", { scope: "all" });

    expect(res).toEqual({ ok: true, alreadyCancelled: false });
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { status: "Cancelled", cancelReason: "CancelledInDali" },
    });
    expect(mockDelete).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "gcal-evt-1" }),
    );
  });

  it("scope=this upserts MeetingException{cancelled:true} and deletes the Google instance, NOT the whole meeting", async () => {
    const mockDelete = vi.mocked(deleteGoogleCalendarEvent);
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue({
      id: "m1",
      organizerId: "org-1",
      status: "Confirmed",
      title: "Weekly sync",
      participantUserIds: ["u2"],
      externalEventId: "gcal-master",
      organizerCalendarLinkId: "link-1",
      organizerCalendarId: "cal-1",
      selectedAt: new Date("2026-09-10T15:00:00Z"),
      durationMinutes: 30,
      recurrenceRule: "FREQ=WEEKLY;BYDAY=WE",
      ownerCalendarEmail: "org@dali.dartmouth.edu",
    });
    const mockLink = prisma as unknown as { userCalendarLink: { findUnique: ReturnType<typeof vi.fn> } };
    mockLink.userCalendarLink = { findUnique: vi.fn().mockResolvedValue({ id: "link-1", enabled: true }) };
    const mockExc = prisma as unknown as { meetingException: { upsert: ReturnType<typeof vi.fn> } };
    mockExc.meetingException.upsert = vi.fn().mockResolvedValue({});

    const res = await cancelScheduledMeeting("m1", "org-1", {
      scope: "this",
      occurrenceStart: "2026-09-17T15:00:00.000Z",
      occurrenceEventId: "gcal-instance-123",
    });
    expect(prisma.meetingExcuseRequest.updateMany).toHaveBeenCalledWith({
      where: { scheduledMeetingId: "m1", state: "Pending", occurrenceStart: new Date("2026-09-17T15:00:00.000Z") },
      data: { state: "Withdrawn" },
    });

    expect(res).toEqual({ ok: true, alreadyCancelled: false });
    // Must NOT mark the whole meeting as Cancelled
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
    // Must upsert exception with cancelled:true
    expect(mockExc.meetingException.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ cancelled: true }),
        update: expect.objectContaining({ cancelled: true }),
      }),
    );
    // Must delete the Google INSTANCE
    expect(mockDelete).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "gcal-instance-123" }),
    );
  });
});

describe("cancelScheduledMeeting — Google ownership", () => {
  const link = prisma as unknown as { userCalendarLink: { findUnique: ReturnType<typeof vi.fn> } };
  const exc = prisma as unknown as { meetingException: { upsert: ReturnType<typeof vi.fn> } };

  const row = (over: Record<string, unknown> = {}) => ({
    id: "m1",
    organizerId: "org-1",
    status: "Confirmed",
    title: "Weekly sync",
    participantUserIds: ["u2"],
    selectedAt: new Date("2026-09-10T15:00:00Z"),
    durationMinutes: 30,
    recurrenceRule: "FREQ=WEEKLY;BYDAY=WE",
    ownerCalendarEmail: "org@dali.dartmouth.edu",
    externalEventId: "gcal-master",
    organizerCalendarLinkId: "link-1",
    organizerCalendarId: "cal-1",
    googleEventOrigin: "Created",
    ...over,
  });

  beforeEach(() => {
    link.userCalendarLink = { findUnique: vi.fn().mockResolvedValue({ id: "link-1", enabled: true }) };
    exc.meetingException.upsert = vi.fn().mockResolvedValue({});
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
  });

  it.each([
    ["Created", "gcal-master"],
    [null, "gcal-master"],
  ])("scope=all deletes the Google event and notifies for origin %s", async (googleEventOrigin, externalEventId) => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row({ googleEventOrigin, externalEventId }));

    await cancelScheduledMeeting("m1", "org-1");

    expect(deleteGoogleCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: "gcal-master" }));
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it.each(["this", "following"] as const)(
    "scope=%s on a one-off cancels the whole meeting, deletes the Google event and tells guests",
    async (scope) => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row({ recurrenceRule: null }));

      const res = await cancelScheduledMeeting("m1", "org-1", {
        scope,
        occurrenceStart: "2026-09-10T15:00:00.000Z",
        occurrenceEventId: "gcal-master",
      });

      expect(res).toEqual({ ok: true, alreadyCancelled: false });
      expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { status: "Cancelled", cancelReason: "CancelledInDali" } });
      expect(exc.meetingException.upsert).not.toHaveBeenCalled();
      expect(deleteGoogleCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: "gcal-master" }));
      expect(mockNotify).toHaveBeenCalledTimes(1);
    },
  );

  it("scope=this on a one-off that was dragged cancels it instead of writing an exception nothing matches", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row({ recurrenceRule: null }));

    await cancelScheduledMeeting("m1", "org-1", { scope: "this", occurrenceStart: "2026-09-10T19:00:00.000Z" });

    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { status: "Cancelled", cancelReason: "CancelledInDali" } });
  });

  it.each(["this", "following"] as const)(
    "scope=%s on a tracked meeting is refused: Google owns which occurrences exist",
    async (scope) => {
      for (const recurrenceRule of ["FREQ=WEEKLY;BYDAY=WE", null]) {
        mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row({ googleEventOrigin: "Tracked", recurrenceRule }));

        const res = await cancelScheduledMeeting("m1", "org-1", {
          scope,
          occurrenceStart: "2026-09-17T15:00:00.000Z",
        });

        expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
      }
      expect(cancelTrackedMeeting).not.toHaveBeenCalled();
      expect(exc.meetingException.upsert).not.toHaveBeenCalled();
      expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
      expect(mockNotify).not.toHaveBeenCalled();
      expect(deleteGoogleCalendarEvent).not.toHaveBeenCalled();
    },
  );

  describe("tracked meeting cancelled in Google", () => {
    const tracked = (over: Record<string, unknown> = {}) =>
      row({ googleEventOrigin: "Tracked", recurrenceRule: "FREQ=WEEKLY;BYDAY=TH", ...over });

    beforeEach(() => {
      vi.mocked(cancelTrackedMeeting).mockResolvedValue({ ok: true });
    });

    it("hands the scope, occurrence and instance id to the Google write and writes nothing in DALI itself", async () => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(tracked());

      const res = await cancelScheduledMeeting("m1", "org-1", {
        scope: "this",
        occurrenceStart: "2026-09-17T15:00:00.000Z",
        occurrenceEventId: "gcal-instance-1",
        inGoogle: true,
      });

      expect(res).toEqual({ ok: true, alreadyCancelled: false });
      expect(cancelTrackedMeeting).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: "this",
          actorUserId: "org-1",
          occurrenceStart: "2026-09-17T15:00:00.000Z",
          occurrenceEventId: "gcal-instance-1",
        }),
      );
      expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
      expect(exc.meetingException.upsert).not.toHaveBeenCalled();
      expect(mockNotify).not.toHaveBeenCalled();
    });

    it("turns scope following at the first occurrence, or on a rule-less meeting, into the whole event", async () => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(tracked());
      await cancelScheduledMeeting("m1", "org-1", { scope: "following", occurrenceStart: "2026-09-10T15:00:00.000Z", inGoogle: true });
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(tracked({ recurrenceRule: null }));
      await cancelScheduledMeeting("m1", "org-1", { scope: "following", occurrenceStart: "2026-09-17T15:00:00.000Z", inGoogle: true });

      expect(vi.mocked(cancelTrackedMeeting).mock.calls.map((c) => c[0].scope)).toEqual(["all", "all"]);
    });

    it("returns Google's refusal untouched", async () => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(tracked());
      vi.mocked(cancelTrackedMeeting).mockResolvedValue({ ok: false, error: "BLOCKED", status: 409 });

      const res = await cancelScheduledMeeting("m1", "org-1", { scope: "all", inGoogle: true });

      expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
      expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
    });

    it("still applies the organizer-or-Core check first", async () => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(tracked());

      const res = await cancelScheduledMeeting("m1", "someone-else", { scope: "all", inGoogle: true });

      expect(res).toMatchObject({ ok: false, status: 403 });
      expect(cancelTrackedMeeting).not.toHaveBeenCalled();
    });

    it("never goes through the tracked write for a meeting DALI created, even when asked", async () => {
      mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row());

      await cancelScheduledMeeting("m1", "org-1", { scope: "all", inGoogle: true });

      expect(cancelTrackedMeeting).not.toHaveBeenCalled();
      expect(deleteGoogleCalendarEvent).toHaveBeenCalled();
    });
  });

  it("scope=following at the first occurrence cancels the whole meeting and deletes the Google event", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row());

    const res = await cancelScheduledMeeting("m1", "org-1", {
      scope: "following",
      occurrenceStart: "2026-09-10T15:00:00.000Z",
    });

    expect(res).toEqual({ ok: true, alreadyCancelled: false });
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { status: "Cancelled", cancelReason: "CancelledInDali" } });
    expect(deleteGoogleCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: "gcal-master" }));
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it("scope=following later in the series still truncates the rule and leaves the meeting open", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row());

    await cancelScheduledMeeting("m1", "org-1", { scope: "following", occurrenceStart: "2026-09-17T15:00:00.000Z" });

    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { recurrenceRule: expect.stringContaining("UNTIL=20260917T145959Z") },
    });
  });

  it("scope=all on a tracked meeting cancels in DALI only: no Google delete, no notices", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row({ googleEventOrigin: "Tracked" }));

    const res = await cancelScheduledMeeting("m1", "org-1");

    expect(res).toEqual({ ok: true, alreadyCancelled: false });
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { status: "Cancelled", cancelReason: "Stopped" },
    });
    expect(deleteGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("scope=all on a legacy row whose id is a split series is never deleted from Google", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(
      row({ googleEventOrigin: null, externalEventId: "gcal-master_R20260928T130000" }),
    );

    await cancelScheduledMeeting("m1", "org-1");

    expect(deleteGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("scope=following on a created meeting still truncates the Google series", async () => {
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(row());

    await cancelScheduledMeeting("m1", "org-1", { scope: "following", occurrenceStart: "2026-09-24T15:00:00.000Z" });

    expect(patchGoogleCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "gcal-master", recurrenceRule: expect.stringContaining("UNTIL=") }),
    );
  });
});

describe("createScheduledMeeting — where a note is filed", () => {
  const mockPage = prisma as unknown as {
    scheduledMeeting: { create: ReturnType<typeof vi.fn> };
    meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
  };
  const labPage = createLabMeetingPage as unknown as ReturnType<typeof vi.fn>;
  const projectPage = createProjectPage as unknown as ReturnType<typeof vi.fn>;
  // A note is a tab of its notebook; these assert where a new notebook goes.
  const notebook = ensureMeetingNotebook as unknown as ReturnType<typeof vi.fn>;
  const filing = resolveFilingFolder as unknown as ReturnType<typeof vi.fn>;

  const base = {
    organizerId: "org-1",
    organizerEmail: "org@dali.dartmouth.edu",
    title: "Core sync",
    durationMinutes: 60,
    scope: { type: "None" } as const,
    startTime: "2026-09-10T15:00:00.000Z",
    meetingType: "Other" as const,
    meetingTypeLabel: "Core meeting",
  };

  beforeEach(() => {
    mockPage.scheduledMeeting.create.mockResolvedValue({ id: "m1", ownerCalendarEmail: base.organizerEmail });
    mockPage.meetingAttendance.createMany.mockResolvedValue({});
  });

  it("reports the notebook the note went into and that it reused it", async () => {
    const res = await createScheduledMeeting({ ...base, isCoreMeeting: true });
    expect(res).toMatchObject({
      ok: true,
      notePageId: "page-tab",
      notebookId: "notebook-1",
      createdNotebook: false,
    });
  });

  it("reports a notebook this call created, so the filing toast can undo it", async () => {
    notebook.mockResolvedValueOnce({ id: "notebook-new", created: true });
    const res = await createScheduledMeeting({ ...base, isCoreMeeting: true });
    expect(res).toMatchObject({ ok: true, notebookId: "notebook-new", createdNotebook: true });
  });

  it("reports no notebook when the meeting keeps no note", async () => {
    const res = await createScheduledMeeting({ ...base, meetingType: undefined, meetingTypeLabel: undefined });
    expect(res).toMatchObject({ ok: true, notePageId: null, notebookId: null, createdNotebook: false });
  });

  it("files a Core meeting that is also about a project in the project's folder, not Core's", async () => {
    // unified-core-project-meetings: a project team meeting can also be Core.
    // buildMeetingArtifactPage checks projectId first, so the note belongs to
    // the project team; the Core hub still surfaces the meeting via isCoreMeeting.
    await createScheduledMeeting({
      ...base,
      isCoreMeeting: true,
      meetingType: "Team",
      meetingTypeLabel: null,
      projectId: "proj-7",
    });

    expect(filing).toHaveBeenCalledWith({ processType: "Project", processId: "proj-7", folderType: "Meetings" }, "org-1");
    expect(notebook).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "project:proj-7:Team:none",
        workspaceType: "Project",
        workspaceId: "proj-7",
        parentPageId: "folder-project",
      }),
    );
    expect(createNotebookTab).toHaveBeenCalledWith(
      expect.objectContaining({ notebookId: "notebook-1", meetingNoteId: "m1" }),
    );
    expect(filing).not.toHaveBeenCalledWith(expect.objectContaining({ processType: "Core" }), expect.anything());
    // The note itself is never a loose page any more.
    expect(projectPage).not.toHaveBeenCalled();
    expect(labPage).not.toHaveBeenCalled();
  });

  it("files a Core meeting's note in Core's own folder", async () => {
    await createScheduledMeeting({
      ...base,
      isCoreMeeting: true,
    });

    expect(filing).toHaveBeenCalledWith({ processType: "Core", processId: "core", folderType: "Meetings" }, "org-1");
    expect(notebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Core", parentPageId: "folder-core" }),
    );
  });

  it("files in the Core workspace, never the Lab, when Core has no folder yet", async () => {
    filing.mockResolvedValueOnce({ folderId: null, viaReceiver: false });

    await createScheduledMeeting({ ...base, isCoreMeeting: true });

    expect(notebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Core", parentPageId: null }));
    expect(filing).toHaveBeenCalledTimes(1);
  });

  it("files a non-Core General note in the Lab's Meeting notes folder", async () => {
    await createScheduledMeeting({ ...base, isCoreMeeting: false });

    expect(filing).toHaveBeenCalledTimes(1);
    expect(filing).toHaveBeenCalledWith({ processType: "Lab", processId: "lab", folderType: "Meetings" }, "org-1");
    expect(notebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Lab", parentPageId: "folder-lab-notes" }),
    );
  });
});

describe("createScheduledMeeting — where a note is filed through receiver folders", () => {
  const mockPage = prisma as unknown as {
    scheduledMeeting: { create: ReturnType<typeof vi.fn> };
    meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
  };
  const notebook = ensureMeetingNotebook as unknown as ReturnType<typeof vi.fn>;
  const resolve = resolveFilingFolder as unknown as ReturnType<typeof vi.fn>;

  const base = {
    organizerId: "org-1",
    organizerEmail: "org@dali.dartmouth.edu",
    title: "Sync",
    durationMinutes: 60,
    scope: { type: "None" } as const,
    startTime: "2026-09-10T15:00:00.000Z",
    meetingType: "Other" as const,
    meetingTypeLabel: "Sync",
  };

  beforeEach(() => {
    mockPage.scheduledMeeting.create.mockResolvedValue({ id: "m1", ownerCalendarEmail: base.organizerEmail });
    mockPage.meetingAttendance.createMany.mockResolvedValue({});
    resolve.mockResolvedValue({ folderId: null, viaReceiver: false });
  });

  it("files a new notebook at the project's Meetings receiver, with the project from the caller", async () => {
    resolve.mockResolvedValue({ folderId: "recv-1", viaReceiver: true });
    vi.mocked(createNotebook).mockResolvedValue({ id: "nb-new" });

    await createScheduledMeeting({ ...base, meetingType: undefined, meetingTypeLabel: undefined, projectId: "proj-7", notebook: { title: "Team sync" } });

    expect(resolve).toHaveBeenCalledWith({ processType: "Project", processId: "proj-7", folderType: "Meetings" }, "org-1");
    expect(createNotebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Project", workspaceId: "proj-7", parentPageId: "recv-1" }),
    );
  });

  describe("a Core meeting held for a project", () => {
    const coreProject = { ...base, isCoreMeeting: true, meetingType: "Team" as const, meetingTypeLabel: null, projectId: "proj-7" };

    beforeEach(() => {
      resolve.mockResolvedValue({ folderId: "recv-1", viaReceiver: true });
    });

    it("keeps isCoreMeeting on the meeting row", async () => {
      await createScheduledMeeting(coreProject);

      expect(mockPage.scheduledMeeting.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ isCoreMeeting: true }) }),
      );
    });

    it("files the notebook only in the project, never in Core's Meetings folder", async () => {
      await createScheduledMeeting(coreProject);

      expect(resolve).not.toHaveBeenCalledWith(expect.objectContaining({ processType: "Core" }), expect.anything());
      expect(createNotebookTab).toHaveBeenCalledTimes(1);
    });
  });

  it("files a Team meeting to the project's Meetings receiver and creates no Team folder", async () => {
    resolve.mockResolvedValue({ folderId: "recv-1", viaReceiver: true });

    await createScheduledMeeting({ ...base, meetingType: "Team", meetingTypeLabel: null, projectId: "proj-7" });

    expect(resolve).toHaveBeenCalledWith(
      { processType: "Project", processId: "proj-7", folderType: "Meetings" },
      "org-1",
    );
    expect(notebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Project", workspaceId: "proj-7", parentPageId: "recv-1" }),
    );
  });

  it.each(["Team", "Partner", "Other"] as const)("files a %s project meeting at the project top level with no receiver", async (meetingType) => {
    await createScheduledMeeting({
      ...base,
      meetingType,
      meetingTypeLabel: meetingType === "Other" ? "Retro" : null,
      projectId: "proj-7",
    });

    expect(notebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Project", workspaceId: "proj-7", parentPageId: null }),
    );
  });

  it("files a Core meeting to Core's Meetings receiver else the Core root", async () => {
    resolve.mockResolvedValue({ folderId: "core-root", viaReceiver: false });

    await createScheduledMeeting({ ...base, isCoreMeeting: true });

    expect(resolve).toHaveBeenCalledWith({ processType: "Core", processId: "core", folderType: "Meetings" }, "org-1");
    expect(notebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Core", parentPageId: "core-root" }),
    );
  });

  it("files a General meeting to the Lab Meetings receiver", async () => {
    resolve.mockResolvedValue({ folderId: "lab-recv", viaReceiver: true });

    await createScheduledMeeting({ ...base, isCoreMeeting: false });

    expect(resolve).toHaveBeenCalledWith({ processType: "Lab", processId: "lab", folderType: "Meetings" }, "org-1");
    expect(notebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Lab", parentPageId: "lab-recv" }));
  });

  it("files a General meeting at the Lab top level when no receiver is marked", async () => {
    await createScheduledMeeting({ ...base, isCoreMeeting: false });

    expect(notebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Lab", parentPageId: null }));
  });

  describe("with simple filing on", () => {
    beforeEach(() => {
      vi.mocked(simpleFilingEnabled).mockResolvedValue(true);
      vi.mocked(ensureLabMeetingsReceiver).mockResolvedValue("lab-meetings");
    });

    it("files a General meeting in the Lab Meetings folder, made if it does not exist", async () => {
      await createScheduledMeeting({ ...base, isCoreMeeting: false });

      expect(ensureLabMeetingsReceiver).toHaveBeenCalledWith("org-1");
      expect(resolve).not.toHaveBeenCalledWith(expect.objectContaining({ processType: "Lab" }), expect.anything());
      expect(notebook).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceType: "Lab", parentPageId: "lab-meetings", restricted: true }),
      );
    });

    it("leaves project and Core filing as they were", async () => {
      await createScheduledMeeting({ ...base, projectId: "proj-7" });
      expect(ensureLabMeetingsReceiver).not.toHaveBeenCalled();
      expect(notebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Project" }));
      expect(notebook).not.toHaveBeenCalledWith(expect.objectContaining({ restricted: true }));
    });
  });
});

describe("createScheduledMeeting — a new notebook files by the space it was started in", () => {
  const mockPage = prisma as unknown as {
    scheduledMeeting: { create: ReturnType<typeof vi.fn> };
    meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
  };
  const resolve = resolveFilingFolder as unknown as ReturnType<typeof vi.fn>;
  const base = {
    organizerId: "org-1",
    organizerEmail: "org@dali.dartmouth.edu",
    title: "Sync",
    durationMinutes: 60,
    scope: { type: "None" } as const,
    startTime: "2026-09-10T15:00:00.000Z",
  };
  const createdMeeting = () => mockPage.scheduledMeeting.create.mock.calls[0]![0].data;

  beforeEach(() => {
    mockPage.scheduledMeeting.create.mockResolvedValue({ id: "m1", ownerCalendarEmail: base.organizerEmail });
    mockPage.meetingAttendance.createMany.mockResolvedValue({});
    vi.mocked(createNotebook).mockResolvedValue({ id: "nb-new" });
    resolve.mockImplementation(async (slot: { processType: string; processId: string }) => ({
      folderId: `${slot.processType}-${slot.processId}-recv`,
      viaReceiver: true,
    }));
  });

  it("files a core space in Core's Meetings receiver, with no Core group on the invite", async () => {
    await createScheduledMeeting({ ...base, isCoreMeeting: true, notebook: { title: "Core sync", space: { kind: "core" } } });

    expect(resolve).toHaveBeenCalledWith({ processType: "Core", processId: "core", folderType: "Meetings" }, "org-1");
    expect(createNotebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Core", workspaceId: null, parentPageId: "Core-core-recv" }),
    );
    expect(createdMeeting()).toMatchObject({ isCoreMeeting: true });
  });

  it("files a core space in Core's Meetings receiver even for a meeting held for a project, and keeps the project", async () => {
    await createScheduledMeeting({
      ...base,
      isCoreMeeting: true,
      projectId: "proj-7",
      meetingType: "Team",
      notebook: { title: "Core sync", space: { kind: "core" } },
    });

    expect(createNotebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Core", parentPageId: "Core-core-recv" }));
    expect(createdMeeting()).toMatchObject({ isCoreMeeting: true, projectId: "proj-7" });
  });

  it("refuses a core space for a meeting that is not a Core meeting, and creates nothing", async () => {
    const res = await createScheduledMeeting({ ...base, notebook: { title: "Core sync", space: { kind: "core" } } });

    expect(res).toEqual({ ok: false, error: "Only Core can start a notebook in Core" });
    expect(createNotebook).not.toHaveBeenCalled();
    expect(mockPage.scheduledMeeting.create).not.toHaveBeenCalled();
  });

  it("files a project space in that project's receiver and gives the meeting that project", async () => {
    await createScheduledMeeting({ ...base, notebook: { title: "Atlas sync", space: { kind: "project", projectId: "proj-9" } } });

    expect(resolve).toHaveBeenCalledWith({ processType: "Project", processId: "proj-9", folderType: "Meetings" }, "org-1");
    expect(createNotebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Project", workspaceId: "proj-9", parentPageId: "Project-proj-9-recv" }),
    );
    expect(createdMeeting()).toMatchObject({ projectId: "proj-9", isCoreMeeting: false });
  });

  it("prefers the space's project over the one the caller gave", async () => {
    await createScheduledMeeting({
      ...base,
      projectId: "proj-1",
      notebook: { title: "Atlas sync", space: { kind: "project", projectId: "proj-9" } },
    });

    expect(createNotebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "proj-9" }));
    expect(createdMeeting()).toMatchObject({ projectId: "proj-9" });
  });

  it("files a lab space in the General Meetings receiver, not the project or Core the meeting would use", async () => {
    await createScheduledMeeting({
      ...base,
      isCoreMeeting: true,
      projectId: "proj-1",
      notebook: { title: "General sync", space: { kind: "lab" } },
    });

    expect(resolve).toHaveBeenCalledWith({ processType: "Lab", processId: "lab", folderType: "Meetings" }, "org-1");
    expect(createNotebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Lab", workspaceId: null, parentPageId: "Lab-lab-recv" }),
    );
  });

  it("files by the meeting's own flags when the choice names no space", async () => {
    await createScheduledMeeting({ ...base, isCoreMeeting: true, notebook: { title: "Core sync" } });

    expect(resolve).toHaveBeenCalledWith({ processType: "Core", processId: "core", folderType: "Meetings" }, "org-1");
  });

  describe("a folder the organizer picked", () => {
    const folderRow = (over: Record<string, unknown> = {}) => ({
      id: "f-1",
      kind: "Folder",
      archivedAt: null,
      workspaceType: "Lab",
      workspaceId: null,
      ...over,
    });
    const mayEdit = (canEdit: boolean) =>
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit, canComment: canEdit });
    const inScope = (scope: string) => vi.mocked(driveFolderCrumbs).mockResolvedValue({ scope, folders: [] });

    it("files the notebook in that folder, not the space's receiver", async () => {
      findFolder(folderRow());
      mayEdit(true);
      inScope("lab");

      await createScheduledMeeting({ ...base, notebook: { title: "Sync", folderPageId: "f-1" } });

      expect(resolve).not.toHaveBeenCalled();
      expect(createNotebook).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceType: "Lab", workspaceId: null, parentPageId: "f-1" }),
      );
      expect(createdMeeting()).toMatchObject({ isCoreMeeting: false, projectId: null });
    });

    it("makes the meeting Core when the folder is in the Core workspace", async () => {
      findFolder(folderRow({ workspaceType: "Core" }));
      mayEdit(true);

      await createScheduledMeeting({ ...base, notebook: { title: "Sync", folderPageId: "f-1" } });

      expect(createNotebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Core", parentPageId: "f-1" }));
      expect(createdMeeting()).toMatchObject({ isCoreMeeting: true });
    });

    it("gives the meeting the project of a project folder", async () => {
      findFolder(folderRow({ workspaceType: "Project", workspaceId: "proj-9" }));
      mayEdit(true);

      await createScheduledMeeting({ ...base, notebook: { title: "Sync", folderPageId: "f-1" } });

      expect(createNotebook).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceType: "Project", workspaceId: "proj-9", parentPageId: "f-1" }),
      );
      expect(createdMeeting()).toMatchObject({ projectId: "proj-9" });
    });

    it("lets the folder decide over a space the caller also sent", async () => {
      findFolder(folderRow({ workspaceType: "Project", workspaceId: "proj-9" }));
      mayEdit(true);

      await createScheduledMeeting({
        ...base,
        notebook: { title: "Sync", folderPageId: "f-1", space: { kind: "project", projectId: "proj-1" } },
      });

      expect(createdMeeting()).toMatchObject({ projectId: "proj-9" });
    });

    it.each([
      ["one the organizer can't edit", () => { findFolder(folderRow()); mayEdit(false); }],
      ["one that does not exist", () => { findFolder(null); }],
      ["an archived one", () => { findFolder(folderRow({ archivedAt: new Date() })); mayEdit(true); }],
      ["a page that is not a folder", () => { findFolder(folderRow({ kind: "Notebook" })); mayEdit(true); }],
    ])("refuses %s and creates nothing", async (_name, arrange) => {
      arrange();

      const res = await createScheduledMeeting({ ...base, notebook: { title: "Sync", folderPageId: "f-1" } });

      expect(res).toEqual({ ok: false, error: "You can't file in that folder" });
      expect(createNotebook).not.toHaveBeenCalled();
      expect(mockPage.scheduledMeeting.create).not.toHaveBeenCalled();
    });
  });
});

describe("createScheduledMeeting — attendance roster", () => {
  const p = prisma as unknown as {
    scheduledMeeting: { create: ReturnType<typeof vi.fn> };
    meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
  };

  beforeEach(() => {
    p.scheduledMeeting.create.mockResolvedValue({
      id: "m1",
      ownerCalendarEmail: "org@dali.dartmouth.edu",
      createdAt: new Date("2026-09-01T12:00:00.000Z"),
    });
    p.meetingAttendance.createMany.mockResolvedValue({});
    mockNotify.mockResolvedValue({ inApp: 2 });
  });

  it("emits created as the organizer, with its source", async () => {
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Quick sync",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: ["u2"] },
      recurrenceRule: "FREQ=WEEKLY",
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.created",
      entityId: "m1",
      actor: { kind: "member", userId: "org-1" },
      data: { source: "manual", recurring: true, projectId: null },
    });
  });

  it("emits a booking's meeting as the system, since the guest booked it", async () => {
    await createScheduledMeeting({
      source: "booking",
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Office hours",
      durationMinutes: 30,
      scope: { type: "None" },
    });
    expect(emit).toHaveBeenCalledWith(prisma, expect.objectContaining({ actor: { kind: "system" }, data: expect.objectContaining({ source: "booking" }) }));
  });

  it("emits nothing when the meeting row cannot be written", async () => {
    p.scheduledMeeting.create.mockRejectedValueOnce(new Error("db down"));
    await expect(
      createScheduledMeeting({
        organizerId: "org-1",
        organizerEmail: "org@dali.dartmouth.edu",
        title: "x",
        durationMinutes: 30,
        scope: { type: "None" },
      }),
    ).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("fans out a roster for a plain meeting with guests (no note, no self check-in)", async () => {
    // The regression this fixes: a Roster meeting with guests but no meeting note
    // used to create zero MeetingAttendance rows, so the wallet scanner rejected
    // every pass as "User was not invited".
    const res = await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Quick sync",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: ["u2", "u3"] },
    });

    expect(res.ok).toBe(true);
    // Unscheduled, so the roster sits on the meeting's only key: its createdAt.
    const occurrenceStart = new Date("2026-09-01T12:00:00.000Z");
    expect(p.meetingAttendance.createMany).toHaveBeenCalledWith({
      data: [
        { scheduledMeetingId: "m1", occurrenceStart, userId: "u2" },
        { scheduledMeetingId: "m1", occurrenceStart, userId: "u3" },
        { scheduledMeetingId: "m1", occurrenceStart, userId: "org-1" },
      ],
      skipDuplicates: true,
    });
  });

  it("stamps every member of a Group-scoped meeting's calendar as changed, not only the organizer", async () => {
    vi.mocked(resolveGroupMembers).mockResolvedValueOnce(["g1", "g2"]);
    p.scheduledMeeting.create.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "m1",
      ownerCalendarEmail: "org@dali.dartmouth.edu",
      createdAt: new Date("2026-09-01T12:00:00.000Z"),
      ...data,
    }));
    const updateMany = prisma.user.updateMany as ReturnType<typeof vi.fn>;
    updateMany.mockClear();

    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Group sync",
      durationMinutes: 30,
      scope: { type: "Group", groupId: "grp-1" },
    });

    const stamped = updateMany.mock.calls.flatMap(([arg]) => arg.where.id.in as string[]);
    expect(new Set(stamped)).toEqual(new Set(["org-1", "g1", "g2"]));
  });

  it("creates no roster for a solo meeting with no guests", async () => {
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Focus block",
      durationMinutes: 60,
      scope: { type: "None" },
    });

    expect(p.meetingAttendance.createMany).not.toHaveBeenCalled();
  });
});

describe("createScheduledMeeting — recordPrompt default", () => {
  const p = prisma as unknown as {
    scheduledMeeting: { create: ReturnType<typeof vi.fn> };
    meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
  };

  beforeEach(() => {
    p.scheduledMeeting.create.mockResolvedValue({
      id: "m1",
      ownerCalendarEmail: "org@dali.dartmouth.edu",
      createdAt: new Date("2026-09-01T12:00:00.000Z"),
    });
    p.meetingAttendance.createMany.mockResolvedValue({});
    mockNotify.mockResolvedValue({ inApp: 0 });
  });

  function manyIds(n: number): string[] {
    return Array.from({ length: n }, (_, i) => `u${i}`);
  }

  it("defaults recordPrompt to false for a SelfCheckIn event with more than 30 participants", async () => {
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "All-lab kickoff",
      durationMinutes: 60,
      scope: { type: "UserList", participantUserIds: manyIds(31) },
      attendanceMode: "SelfCheckIn",
    });

    expect(p.scheduledMeeting.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recordPrompt: false }) }),
    );
  });

  it("keeps recordPrompt true for a SelfCheckIn event with 30 or fewer participants", async () => {
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Team standup",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: manyIds(30) },
      attendanceMode: "SelfCheckIn",
    });

    expect(p.scheduledMeeting.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recordPrompt: true }) }),
    );
  });

  it("keeps recordPrompt true for a large Roster meeting (the cap is SelfCheckIn-only)", async () => {
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Big roster meeting",
      durationMinutes: 60,
      scope: { type: "UserList", participantUserIds: manyIds(40) },
    });

    expect(p.scheduledMeeting.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recordPrompt: true }) }),
    );
  });

  it("starts the self check-in clock when the meeting is created with self check-in on", async () => {
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "All-lab",
      durationMinutes: 60,
      scope: { type: "UserList", participantUserIds: manyIds(3) },
      attendanceMode: "SelfCheckIn",
    });
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Standup",
      durationMinutes: 15,
      scope: { type: "UserList", participantUserIds: manyIds(3) },
    });

    expect(p.scheduledMeeting.create.mock.calls[0][0].data.selfCheckInSince).toBeInstanceOf(Date);
    expect(p.scheduledMeeting.create.mock.calls[1][0].data.selfCheckInSince).toBeNull();
  });

  it("stores optional guests, keeping only invited people other than the organizer", async () => {
    await createScheduledMeeting({
      organizerId: "org-1",
      organizerEmail: "org@dali.dartmouth.edu",
      title: "Design sync",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: ["u1", "u2", "org-1"] },
      optionalUserIds: ["u2", "org-1", "stranger"],
    });

    expect(p.scheduledMeeting.create.mock.calls[0][0].data.optionalUserIds).toEqual(["u2"]);
  });
});

// The regression this covers: the invite form collected a location and a
// description and the create path dropped both, so they reached neither the
// meeting, the Google event, nor the invite that went out to guests.

describe("createScheduledMeeting — location and description", () => {
  const p = prisma as unknown as {
    scheduledMeeting: { create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
    meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
    userCalendarLink: { findUnique: ReturnType<typeof vi.fn> };
    user: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
  };

  const base = {
    organizerId: "org-1",
    organizerEmail: "org@dali.dartmouth.edu",
    title: "Design review",
    durationMinutes: 45,
    startTime: "2026-09-22T17:00:00.000Z",
    scope: { type: "UserList" as const, participantUserIds: ["u2"] },
    location: "Baker 101",
    description: "Bring the latest mocks.",
  };

  beforeEach(() => {
    p.scheduledMeeting.create.mockResolvedValue({
      id: "m1",
      ownerCalendarEmail: "org@dali.dartmouth.edu",
    });
    p.scheduledMeeting.update.mockResolvedValue({});
    p.meetingAttendance.createMany.mockResolvedValue({});
    p.user.findMany.mockResolvedValue([
      {
        id: "u2",
        firstName: "Ally",
        lastName: "Kim",
        daliEmail: "ally@dali.dartmouth.edu",
        timeZone: "America/Los_Angeles",
      },
    ]);
    p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });
    mockNotify.mockResolvedValue({ inApp: 1 });
  });

  it("stores both on the meeting and mirrors them onto the Google event", async () => {
    p.userCalendarLink.findUnique.mockResolvedValue({
      id: "link-1",
      userId: "org-1",
      externalEmail: "org@dali.dartmouth.edu",
      enabled: true,
    });
    vi.mocked(createGoogleCalendarEvent).mockResolvedValue({
      eventId: "gcal-1",
      iCalUID: "gcal-1@google.com",
      htmlLink: null,
      meetUrl: null,
    });

    const res = await createScheduledMeeting({ ...base, organizerCalendarLinkId: "link-1" });

    expect(res.ok).toBe(true);
    expect(p.scheduledMeeting.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          location: "Baker 101",
          description: "Bring the latest mocks.",
        }),
      }),
    );
    expect(createGoogleCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        location: "Baker 101",
        description: "Bring the latest mocks.",
      }),
    );
  });

  it("marks a meeting it pushed to Google as Created", async () => {
    p.userCalendarLink.findUnique.mockResolvedValue({
      id: "link-1",
      userId: "org-1",
      externalEmail: "org@dali.dartmouth.edu",
      enabled: true,
    });
    vi.mocked(createGoogleCalendarEvent).mockResolvedValue({
      eventId: "gcal-1",
      iCalUID: "gcal-1@google.com",
      htmlLink: null,
      meetUrl: null,
    });

    await createScheduledMeeting({ ...base, organizerCalendarLinkId: "link-1" });

    expect(p.scheduledMeeting.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ externalEventId: "gcal-1", googleEventOrigin: "Created" }),
      }),
    );
  });

  it("stores what it pushed as the last-synced snapshot", async () => {
    p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", userId: "org-1", externalEmail: "org@dali.dartmouth.edu", enabled: true });
    vi.mocked(createGoogleCalendarEvent).mockResolvedValue({ eventId: "gcal-1", iCalUID: "gcal-1@google.com", htmlLink: null, meetUrl: null });

    await createScheduledMeeting({ ...base, organizerCalendarLinkId: "link-1", recurrenceRule: "FREQ=WEEKLY;BYDAY=TH" });

    expect(p.scheduledMeeting.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          googleSnapshot: { startIso: "2026-09-22T17:00:00.000Z", durationMinutes: 45, rule: "FREQ=WEEKLY;BYDAY=TH", title: "Design review" },
        }),
      }),
    );
  });

  it("pushes nothing to Google when skipGoogle is set", async () => {
    p.userCalendarLink.findUnique.mockResolvedValue({
      id: "link-1",
      userId: "org-1",
      externalEmail: "org@dali.dartmouth.edu",
      enabled: true,
    });

    await createScheduledMeeting({ ...base, organizerCalendarLinkId: "link-1", skipGoogle: true });

    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
  });

  it("invites email guests through the Google event even with no members invited", async () => {
    p.userCalendarLink.findUnique.mockResolvedValue({
      id: "link-1",
      userId: "org-1",
      externalEmail: "org@dali.dartmouth.edu",
      enabled: true,
    });
    p.user.findMany.mockResolvedValue([]);
    vi.mocked(createGoogleCalendarEvent).mockResolvedValue({
      eventId: "gcal-1",
      iCalUID: "gcal-1@google.com",
      htmlLink: null,
      meetUrl: null,
    });

    const res = await createScheduledMeeting({
      ...base,
      scope: { type: "None" },
      organizerCalendarLinkId: "link-1",
      guestEmails: ["Partner@Example.com", "not-an-email"],
    });

    expect(res.ok).toBe(true);
    expect(p.scheduledMeeting.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ guestEmails: ["partner@example.com"] }),
      }),
    );
    expect(createGoogleCalendarEvent).toHaveBeenCalledWith(
      expect.objectContaining({ attendees: [{ email: "partner@example.com" }] }),
    );
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("carries both into the ICS and the invite body when we send the invite ourselves", async () => {
    const res = await createScheduledMeeting(base);

    expect(res.ok).toBe(true);
    const call = mockNotify.mock.calls[0]![0];
    // The invite's when-where-and-what lines reach the template as one detail
    // value, because the in-app feed and the Slack DM have no attachment. It is
    // per-recipient so the start reads in that person's own zone — u2 is on
    // Pacific, and 17:00 UTC is 10:00 AM there — rather than as a raw instant.
    expect(call.recipients[0].vars.itemDetail).toContain(
      "Starts Tue, Sep 22, 10:00 AM PT",
    );
    expect(call.recipients[0].vars.itemDetail).toContain("Location: Baker 101");
    expect(call.recipients[0].vars.itemDetail).toContain("Bring the latest mocks.");
    expect(call.recipients[0].ics).toContain("LOCATION:Baker 101");
    expect(call.recipients[0].ics).toContain("DESCRIPTION:Bring the latest mocks.");
  });

  it("stores null rather than an empty string for a field left blank", async () => {
    await createScheduledMeeting({ ...base, location: "", description: "   " });

    expect(p.scheduledMeeting.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ location: null, description: null }),
      }),
    );
  });
});

const FUTURE = new Date(Date.now() + 30 * 24 * 3_600_000);
const PAST = new Date(Date.now() - 30 * 24 * 3_600_000);

describe("updateScheduledMeeting", () => {
  const p = prisma as unknown as {
    scheduledMeeting: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
    meetingAttendance: {
      findMany: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    userCalendarLink: { findUnique: ReturnType<typeof vi.fn> };
    user: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
  };
  const mockPatch = vi.mocked(patchGoogleCalendarEvent);

  const meetingRow = (over: Record<string, unknown> = {}) => ({
    id: "m1",
    organizerId: "org-1",
    status: "Confirmed",
    title: "Old title",
    participantUserIds: ["org-1", "u2", "u3"],
    selectedAt: new Date("2026-09-10T15:00:00Z"),
    durationMinutes: 30,
    ownerCalendarEmail: "org@dali.dartmouth.edu",
    externalEventId: null,
    organizerCalendarLinkId: null,
    organizerCalendarId: null,
    meetingType: null,
    attendanceMode: "Roster",
    ...over,
  });

  beforeEach(() => {
    p.scheduledMeeting.update.mockImplementation(async (a: { data: unknown }) => ({
      id: "m1",
      ...(a.data as object),
    }));
    p.meetingAttendance.createMany.mockResolvedValue({});
    p.meetingAttendance.deleteMany.mockResolvedValue({ count: 0 });
    mockNotify.mockResolvedValue({ inApp: 1 });
  });

  it("reconciles the roster, re-syncs Google, and notifies added/removed guests", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({
        externalEventId: "gcal-1",
        organizerCalendarLinkId: "link-1",
        organizerCalendarId: "cal-1",
      }),
    );
    p.meetingAttendance.findMany.mockResolvedValue([
      { userId: "org-1", occurrenceStart: FUTURE },
      { userId: "u2", occurrenceStart: FUTURE },
      { userId: "u3", occurrenceStart: FUTURE },
    ]);
    p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true });
    p.user.findMany.mockResolvedValue([
      { id: "u2", firstName: "Bee", lastName: "Two", daliEmail: "u2@dali.dartmouth.edu", dartmouthEmail: null },
      { id: "u4", firstName: "Dee", lastName: "Four", daliEmail: "u4@dali.dartmouth.edu", dartmouthEmail: null },
    ]);
    p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "New title",
      durationMinutes: 45,
      scope: { type: "UserList", participantUserIds: ["u2", "u4"] },
      startTime: "2026-09-11T16:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    expect(syncBookingsToMeeting).toHaveBeenCalledWith("m1", "org-1");
    // u4 added, u3 removed, u2 + organizer retained (rows untouched).
    expect(p.meetingAttendance.createMany).toHaveBeenCalledWith({
      data: [
        {
          scheduledMeetingId: "m1",
          occurrenceStart: new Date("2026-09-11T16:00:00.000Z"),
          userId: "u4",
        },
      ],
      skipDuplicates: true,
    });
    expect(p.meetingAttendance.deleteMany).toHaveBeenCalledWith({
      where: { scheduledMeetingId: "m1", userId: { in: ["u3"] }, occurrenceStart: { gte: expect.any(Date) } },
    });
    expect(syncMeetingShares).toHaveBeenCalledWith("m1");
    expect(mockPatch).toHaveBeenCalledTimes(1);
    const patch = mockPatch.mock.calls[0][0];
    expect(patch).toMatchObject({
      eventId: "gcal-1",
      calendarId: "cal-1",
      summary: "New title",
      sendUpdates: "all",
    });
    expect((patch.attendees ?? []).map((a) => a.email).sort()).toEqual([
      "u2@dali.dartmouth.edu",
      "u4@dali.dartmouth.edu",
    ]);
    const events = mockNotify.mock.calls.map((c) => c[0].eventType);
    expect(events).toContain("meeting.invite");
    expect(events).toContain("meeting.cancelled");
  });

  it("marks optional guests optional on the Google event", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({
        externalEventId: "gcal-1",
        organizerCalendarLinkId: "link-1",
        organizerCalendarId: "cal-1",
        optionalUserIds: ["u2"],
      }),
    );
    p.meetingAttendance.findMany.mockResolvedValue([]);
    p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true });
    p.user.findMany.mockResolvedValue([
      { id: "u2", firstName: "Bee", lastName: "Two", daliEmail: "u2@dali.dartmouth.edu", dartmouthEmail: null },
      { id: "u3", firstName: "Cee", lastName: "Three", daliEmail: "u3@dali.dartmouth.edu", dartmouthEmail: null },
    ]);
    p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });

    await updateScheduledMeeting("m1", "org-1", {
      title: "Old title",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: ["u2", "u3"] },
      startTime: "2026-09-10T15:00:00.000Z",
    });

    expect(mockPatch.mock.calls[0][0].attendees).toEqual([
      { email: "u2@dali.dartmouth.edu", displayName: "Bee Two", optional: true },
      { email: "u3@dali.dartmouth.edu", displayName: "Cee Three" },
    ]);
  });

  describe("Google sync bookkeeping", () => {
    const googleMeeting = () =>
      meetingRow({ externalEventId: "gcal-1", organizerCalendarLinkId: "link-1", organizerCalendarId: "cal-1", recurrenceRule: null });
    const edit = (over: Record<string, unknown> = {}) =>
      updateScheduledMeeting("m1", "org-1", {
        title: "New title",
        durationMinutes: 45,
        scope: { type: "UserList", participantUserIds: [] },
        startTime: "2026-09-11T16:00:00.000Z",
        ...over,
      });

    beforeEach(() => {
      p.scheduledMeeting.findUnique.mockResolvedValue(googleMeeting());
      p.meetingAttendance.findMany.mockResolvedValue([]);
      p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true });
      p.user.findMany.mockResolvedValue([]);
      p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });
      vi.mocked(readBeforeWrite).mockClear();
      vi.mocked(recordPushedSnapshot).mockClear();
      vi.mocked(markPushPending).mockClear();
    });

    it("reads Google before an all-occurrences edit, but not before a single-occurrence one", async () => {
      await edit();
      expect(readBeforeWrite).toHaveBeenCalledWith("m1");
      vi.mocked(readBeforeWrite).mockClear();
      await edit({ editScope: "this", occurrenceStart: "2026-09-10T15:00:00.000Z" });
      expect(readBeforeWrite).not.toHaveBeenCalled();
    });

    it("records what it pushed so the next read can tell who changed what", async () => {
      await edit();
      expect(recordPushedSnapshot).toHaveBeenCalledWith("m1", {
        startIso: "2026-09-11T16:00:00.000Z",
        durationMinutes: 45,
        rule: null,
        title: "New title",
      });
      expect(markPushPending).not.toHaveBeenCalled();
    });

    it("marks the push pending when Google refuses it, so the job retries", async () => {
      mockPatch.mockRejectedValueOnce(new Error("Google down"));
      const res = await edit();
      expect(res.ok && res.gcalError).toBe("Google down");
      expect(markPushPending).toHaveBeenCalledWith("m1");
      expect(recordPushedSnapshot).not.toHaveBeenCalled();
    });
  });

  it("stores location and description and passes them through to the Google patch", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({
        externalEventId: "gcal-1",
        organizerCalendarLinkId: "link-1",
        organizerCalendarId: "cal-1",
      }),
    );
    p.meetingAttendance.findMany.mockResolvedValue([{ userId: "org-1" }, { userId: "u2" }]);
    p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true });
    p.user.findMany.mockResolvedValue([
      { id: "u2", firstName: "Bee", lastName: "Two", daliEmail: "u2@dali.dartmouth.edu", dartmouthEmail: null },
    ]);
    p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "Synced",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: ["u2"] },
      startTime: "2026-09-11T16:00:00.000Z",
      location: "Room 5",
      description: "Bring laptops",
    });

    expect(res.ok).toBe(true);
    expect(mockPatch.mock.calls[0][0]).toMatchObject({
      location: "Room 5",
      description: "Bring laptops",
    });
    // Also persisted, so reopening the meeting shows what was typed.
    expect(p.scheduledMeeting.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ location: "Room 5", description: "Bring laptops" }),
      }),
    );
  });

  it("leaves a stored location alone when the edit omits it, and clears it on \"\"", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow({ location: "Room 5" }));
    p.meetingAttendance.findMany.mockResolvedValue([{ userId: "org-1" }, { userId: "u2" }]);

    const edit = {
      title: "Synced",
      durationMinutes: 30,
      scope: { type: "UserList" as const, participantUserIds: ["u2"] },
      startTime: "2026-09-11T16:00:00.000Z",
    };

    await updateScheduledMeeting("m1", "org-1", edit);
    expect(p.scheduledMeeting.update.mock.calls[0]![0].data).not.toHaveProperty("location");

    await updateScheduledMeeting("m1", "org-1", { ...edit, location: "" });
    expect(p.scheduledMeeting.update.mock.calls[1]![0].data).toMatchObject({ location: null });
  });

  it("lets Core edit a meeting they don't organize", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow());
    p.meetingAttendance.findMany.mockResolvedValue([
      { userId: "org-1" },
      { userId: "u2" },
      { userId: "u3" },
    ]);

    const res = await updateScheduledMeeting("m1", "core-9", {
      title: "Renamed",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: ["u2", "u3"] },
      startTime: "2026-09-10T15:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    expect(p.scheduledMeeting.update).toHaveBeenCalled();
    // No Google event to touch, and no roster change → no patch, no notify.
    expect(mockPatch).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("keeps the organizer on the roster of a typeless meeting that has a notebook", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({ participantUserIds: [], notebookId: "nb-1", attendanceMode: "None" }),
    );
    p.meetingAttendance.findMany.mockResolvedValue([]);

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "Solo",
      durationMinutes: 30,
      scope: { type: "None" },
      startTime: "2026-09-10T15:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    expect(p.meetingAttendance.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [expect.objectContaining({ userId: "org-1" })] }),
    );
  });

  it("drops the roster of a typeless meeting with no notebook once its guests go", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({ participantUserIds: [], notebookId: null, attendanceMode: "None" }),
    );
    p.meetingAttendance.findMany.mockResolvedValue([{ userId: "org-1", occurrenceStart: FUTURE }]);

    await updateScheduledMeeting("m1", "org-1", {
      title: "Solo",
      durationMinutes: 30,
      scope: { type: "None" },
      startTime: "2026-09-10T15:00:00.000Z",
    });

    expect(p.meetingAttendance.createMany).not.toHaveBeenCalled();
    expect(p.meetingAttendance.deleteMany).toHaveBeenCalled();
  });

  it("403s a non-organizer who isn't Core", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow());

    const res = await updateScheduledMeeting("m1", "intruder", {
      title: "Nope",
      durationMinutes: 30,
      scope: { type: "None" },
    });

    expect(res).toEqual({
      ok: false,
      error: "Only the organizer or Core can edit this meeting",
      status: 403,
    });
    expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits one updated event for a whole-meeting edit, in the same transaction as the writes", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow());
    p.meetingAttendance.findMany.mockResolvedValue([{ userId: "org-1" }, { userId: "u2" }, { userId: "u3" }]);
    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "New title",
      durationMinutes: 45,
      scope: { type: "UserList", participantUserIds: ["u2", "u3"] },
      startTime: "2026-09-10T15:00:00.000Z",
    });
    expect(res.ok).toBe(true);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.updated",
      entityId: "m1",
      actor: { kind: "member", userId: "org-1" },
      data: { scope: "all", field: null },
    });
    expect(vi.mocked(prisma.$transaction)).toHaveBeenCalled();
  });

  it("emits nothing when the update write throws", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow());
    p.meetingAttendance.findMany.mockResolvedValue([]);
    p.scheduledMeeting.update.mockRejectedValueOnce(new Error("db down"));
    await expect(
      updateScheduledMeeting("m1", "org-1", {
        title: "x",
        durationMinutes: 30,
        scope: { type: "None" },
        startTime: "2026-09-10T15:00:00.000Z",
      }),
    ).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("refuses to edit a cancelled meeting", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow({ status: "Cancelled" }));

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "X",
      durationMinutes: 30,
      scope: { type: "None" },
    });

    expect(res).toEqual({ ok: false, error: "This meeting has been cancelled", status: 400 });
    expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("surfaces a Google failure without failing the edit", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({
        externalEventId: "gcal-1",
        organizerCalendarLinkId: "link-1",
        organizerCalendarId: "cal-1",
        participantUserIds: ["org-1", "u2"],
      }),
    );
    p.meetingAttendance.findMany.mockResolvedValue([{ userId: "org-1" }, { userId: "u2" }]);
    p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true });
    p.user.findMany.mockResolvedValue([
      { id: "u2", firstName: "B", lastName: "T", daliEmail: "u2@dali.dartmouth.edu", dartmouthEmail: null },
    ]);
    p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });
    mockPatch.mockRejectedValueOnce(new Error("Google events.patch failed (403): forbidden"));

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "Same",
      durationMinutes: 30,
      scope: { type: "UserList", participantUserIds: ["u2"] },
      startTime: "2026-09-10T15:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    if (res.ok) expect(res.gcalError).toContain("events.patch failed");
  });

  it("keeps a Group meeting scoped to its group when guests ride along", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow());
    p.meetingAttendance.findMany.mockResolvedValue([{ userId: "org-1" }, { userId: "u2" }]);
    vi.mocked(resolveGroupMembers).mockResolvedValueOnce(["u2", "u3"]);

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "Old title",
      durationMinutes: 30,
      scope: { type: "Group", groupId: "g1", extraUserIds: ["u9", "u2"] },
      startTime: "2026-09-10T15:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    const data = p.scheduledMeeting.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ scopeType: "Group", scopeId: "g1" });
    expect(data.participantUserIds.sort()).toEqual(["u2", "u3", "u9"]);
  });

  it("scope=this writes a MeetingException and patches the Google INSTANCE, not the master row", async () => {
    const baseRow = meetingRow({
      externalEventId: "gcal-master",
      organizerCalendarLinkId: "link-1",
      organizerCalendarId: "cal-1",
      recurrenceRule: "FREQ=WEEKLY;BYDAY=WE",
      scopeType: "UserList",
      scopeId: null,
      isCoreMeeting: false,
      meetingTypeLabel: null,
      projectId: null,
    });
    // First call: load meeting for auth check; second call: reload after exception upsert
    p.scheduledMeeting.findUnique
      .mockResolvedValueOnce(baseRow)
      .mockResolvedValueOnce(baseRow);
    p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true });

    const mockP = p as unknown as {
      meetingException: { upsert: ReturnType<typeof vi.fn> };
    };
    mockP.meetingException.upsert = vi.fn().mockResolvedValue({});

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "This occurrence title",
      durationMinutes: 45,
      scope: { type: "UserList", participantUserIds: ["u2"] },
      startTime: "2026-09-17T15:00:00.000Z",
      editScope: "this",
      occurrenceStart: "2026-09-17T14:00:00.000Z",
      occurrenceEventId: "gcal-instance-1",
    });

    expect(res.ok).toBe(true);
    // Must write a MeetingException (not cancelled)
    expect(mockP.meetingException.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          cancelled: false,
          overrideTitle: "This occurrence title",
        }),
        update: expect.objectContaining({
          cancelled: false,
          overrideTitle: "This occurrence title",
        }),
      }),
    );
    // Must patch the INSTANCE event id, not the master
    expect(mockPatch).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "gcal-instance-1" }),
    );
    // Must NOT update the master scheduledMeeting row's fields
    expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.updated",
      entityId: "m1",
      actor: { kind: "member", userId: "org-1" },
      data: { scope: "this", field: null },
    });
  });

  it("a participant who isn't the organizer or Core is 403'd", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow({ participantUserIds: ["u-guest"] }));

    const res = await updateScheduledMeeting("m1", "u-guest", {
      title: "Nope",
      durationMinutes: 30,
      scope: { type: "None" },
    });

    expect(res).toMatchObject({ ok: false, status: 403 });
    expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
  });

  it("scope=following truncates master recurrenceRule and calls createGoogleCalendarEvent for new series", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({
        externalEventId: "gcal-master",
        organizerCalendarLinkId: "link-1",
        organizerCalendarId: "cal-1",
        recurrenceRule: "FREQ=WEEKLY;BYDAY=WE",
        participantUserIds: ["org-1", "u2"],
        scopeType: "UserList",
        scopeId: null,
        isCoreMeeting: false,
        meetingTypeLabel: null,
        projectId: null,
        rooms: [{ id: "room-1" }],
      }),
    );
    p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true, externalEmail: "org@test.com", userId: "org-1" });
    p.meetingAttendance.findMany.mockResolvedValue([{ userId: "org-1" }, { userId: "u2" }]);
    // Return 2 users so googleAttendeesFor produces attendees → Google push fires
    p.user.findMany.mockResolvedValue([
      { id: "org-1", firstName: "Org", lastName: "One", daliEmail: "org@test.com", dartmouthEmail: null },
      { id: "u2", firstName: "U", lastName: "Two", daliEmail: "u2@test.com", dartmouthEmail: null },
    ]);
    p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });
    // createScheduledMeeting will call scheduledMeeting.create
    const mockCreate = p as unknown as { scheduledMeeting: { create: ReturnType<typeof vi.fn> } };
    mockCreate.scheduledMeeting.create = vi.fn().mockResolvedValue({
      id: "m-new",
      ownerCalendarEmail: "org@test.com",
      externalEventId: null,
      meetingUrl: null,
    });
    p.meetingAttendance.createMany.mockResolvedValue({});
    vi.mocked(createGoogleCalendarEvent).mockResolvedValue({ eventId: "gcal-new", iCalUID: "gcal-new@google.com", htmlLink: null, meetUrl: null });

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "New series title",
      durationMinutes: 60,
      scope: { type: "UserList", participantUserIds: ["u2"] },
      startTime: "2026-09-24T14:00:00.000Z",
      editScope: "following",
      occurrenceStart: "2026-09-24T14:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    // The master must be updated with a recurrenceRule containing UNTIL=
    expect(p.scheduledMeeting.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recurrenceRule: expect.stringContaining("UNTIL="),
        }),
      }),
    );
    // A new Google event must be created for the new series
    expect(createGoogleCalendarEvent).toHaveBeenCalled();
    // The new series keeps the rooms the original occupied.
    expect(mockCreate.scheduledMeeting.create.mock.calls[0]![0].data.rooms).toEqual({
      connect: [{ id: "room-1" }],
    });
  });

  describe("whole-series edits", () => {
    const WEEK = 7 * 24 * 3_600_000;
    const FIRST = new Date("2026-09-10T15:00:00Z");
    const week5 = new Date(FIRST.getTime() + 5 * WEEK);
    const series = (over: Record<string, unknown> = {}) =>
      meetingRow({
        recurrenceRule: "FREQ=WEEKLY;COUNT=12",
        selectedAt: FIRST,
        participantUserIds: ["u2"],
        scopeType: "UserList",
        scopeId: null,
        ...over,
      });
    const edit = (over: Record<string, unknown> = {}) =>
      updateScheduledMeeting("m1", "org-1", {
        title: "Weekly",
        durationMinutes: 30,
        scope: { type: "UserList", participantUserIds: ["u2"] },
        recurrenceRule: "FREQ=WEEKLY;COUNT=12",
        startTime: week5.toISOString(),
        occurrenceStart: week5.toISOString(),
        ...over,
      });
    const rawCalls = () => vi.mocked(prisma.$executeRawUnsafe).mock.calls;

    beforeEach(() => {
      p.meetingAttendance.findMany.mockResolvedValue([]);
    });

    it("a title-only edit opened from week 5 leaves the series start and every key where they were", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series());

      await edit();

      expect(p.scheduledMeeting.update.mock.calls[0][0].data.selectedAt).toEqual(FIRST);
      expect(rawCalls()).toHaveLength(0);
    });

    it("a title-only edit from week 5 pushes the series start, not the instance, to Google", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(
        series({ externalEventId: "gcal-1", organizerCalendarLinkId: "link-1", organizerCalendarId: "cal-1" }),
      );
      p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true });
      p.user.findMany.mockResolvedValue([]);
      p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });

      await edit();

      expect(mockPatch.mock.calls[0][0]).toMatchObject({
        startIso: FIRST.toISOString(),
        endIso: new Date(FIRST.getTime() + 30 * 60_000).toISOString(),
      });
    });

    it("moving the instance an hour moves the series start and every key by that hour", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series());

      await edit({ startTime: new Date(week5.getTime() + 3_600_000).toISOString() });

      expect(p.scheduledMeeting.update.mock.calls[0][0].data.selectedAt).toEqual(new Date(FIRST.getTime() + 3_600_000));
      expect(rawCalls().length).toBeGreaterThan(0);
      expect(rawCalls().some(([, hop]) => hop === `${3_600_000 - 100 * 365 * 24 * 3_600_000} milliseconds`)).toBe(true);
    });

    it("measures the change from where an already-moved occurrence is shown, not from its original start", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series());
      const shown = new Date(week5.getTime() + 2 * 3_600_000);
      vi.mocked(prisma.meetingException.findUnique).mockResolvedValue({ overrideStart: shown } as never);

      await edit({ startTime: shown.toISOString() });

      expect(p.scheduledMeeting.update.mock.calls[0][0].data.selectedAt).toEqual(FIRST);
      expect(rawCalls()).toHaveLength(0);
    });

    it("a one-off edited from the time it was dragged to takes that time and drops the stale exception", async () => {
      const dragged = new Date(FIRST.getTime() + 4 * 3_600_000);
      p.scheduledMeeting.findUnique.mockResolvedValue(series({ recurrenceRule: null }));

      await edit({ recurrenceRule: null, occurrenceStart: undefined, startTime: dragged.toISOString() });

      expect(p.scheduledMeeting.update.mock.calls[0][0].data.selectedAt).toEqual(dragged);
      expect(prisma.meetingException.deleteMany).toHaveBeenCalledWith({ where: { scheduledMeetingId: "m1" } });
    });

    it("removing a guest drops them from Optional and withdraws their pending requests", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(
        series({ participantUserIds: ["u2", "u3"], optionalUserIds: ["u2", "u3"] }),
      );
      p.meetingAttendance.findMany.mockResolvedValue([]);

      await edit();

      expect(p.scheduledMeeting.update.mock.calls[0][0].data.optionalUserIds).toEqual(["u2"]);
      expect(prisma.meetingExcuseRequest.updateMany).toHaveBeenCalledWith({
        where: { scheduledMeetingId: "m1", userId: { in: ["u3"] }, state: "Pending" },
        data: { state: "Withdrawn" },
      });
    });

    it("saves the optional guests an edit sends", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series({ participantUserIds: ["u2", "u3"], optionalUserIds: [] }));

      await edit({ scope: { type: "UserList", participantUserIds: ["u2", "u3"] }, optionalUserIds: ["u3", "nobody"] });

      expect(p.scheduledMeeting.update.mock.calls[0][0].data.optionalUserIds).toEqual(["u3"]);
      expect(prisma.meetingExcuseRequest.updateMany).not.toHaveBeenCalled();
    });

    it("removing a guest deletes only their rows from now on", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series({ participantUserIds: ["u2", "u3"] }));
      p.meetingAttendance.findMany.mockResolvedValue([
        { userId: "org-1", occurrenceStart: FUTURE },
        { userId: "u2", occurrenceStart: FUTURE },
        { userId: "u3", occurrenceStart: PAST },
        { userId: "u3", occurrenceStart: FUTURE },
      ]);

      await edit();

      expect(p.meetingAttendance.deleteMany).toHaveBeenCalledWith({
        where: { scheduledMeetingId: "m1", userId: { in: ["u3"] }, occurrenceStart: { gte: expect.any(Date) } },
      });
    });

    it("keeps a walk-in's past check-ins: someone with only past rows is never deleted or told they were removed", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series());
      p.meetingAttendance.findMany.mockResolvedValue([
        { userId: "org-1", occurrenceStart: PAST },
        { userId: "walk-in", occurrenceStart: PAST },
      ]);

      await edit();

      expect(p.meetingAttendance.deleteMany).not.toHaveBeenCalled();
      expect(mockNotify).not.toHaveBeenCalled();
    });

    it("still tells a removed invitee who had no rows yet", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series({ participantUserIds: ["u2", "u3"] }));
      p.user.findMany.mockResolvedValue([]);

      await edit();

      expect(mockNotify.mock.calls.flatMap((c) => c[0].recipients.map((r: { userId: string }) => r.userId))).toEqual(["u3"]);
    });

    it("seeds an added guest on the next occurrence still ahead, not the first one", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series({ recurrenceRule: "FREQ=WEEKLY", participantUserIds: ["u2"] }));
      p.user.findMany.mockResolvedValue([]);

      await edit({
        recurrenceRule: "FREQ=WEEKLY",
        scope: { type: "UserList", participantUserIds: ["u2", "u4"] },
        startTime: week5.toISOString(),
      });

      const seeded = p.meetingAttendance.createMany.mock.calls[0][0].data as { occurrenceStart: Date }[];
      expect(seeded.length).toBeGreaterThan(0);
      for (const row of seeded) {
        expect(row.occurrenceStart.getTime()).toBeGreaterThan(Date.now());
        expect(row.occurrenceStart.getTime()).toBeLessThan(Date.now() + WEEK + 24 * 3_600_000);
      }
    });

    it("seeds nothing for an added guest once the series has ended", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(series({ recurrenceRule: "FREQ=WEEKLY;COUNT=3" }));
      p.user.findMany.mockResolvedValue([]);

      await edit({ scope: { type: "UserList", participantUserIds: ["u2", "u4"] }, recurrenceRule: "FREQ=WEEKLY;COUNT=3" });

      expect(p.meetingAttendance.createMany).not.toHaveBeenCalled();
    });
  });

  describe("Google ownership", () => {
    const mockP = p as unknown as { meetingException: { upsert: ReturnType<typeof vi.fn> } };
    const owned = (over: Record<string, unknown> = {}) =>
      meetingRow({
        externalEventId: "gcal-master",
        organizerCalendarLinkId: "link-1",
        organizerCalendarId: "cal-1",
        recurrenceRule: "FREQ=WEEKLY;BYDAY=WE",
        scopeType: "UserList",
        scopeId: null,
        isCoreMeeting: false,
        meetingTypeLabel: null,
        projectId: null,
        rooms: [],
        guestEmails: [],
        ...over,
      });

    beforeEach(() => {
      mockP.meetingException.upsert = vi.fn().mockResolvedValue({});
      p.userCalendarLink.findUnique.mockResolvedValue({
        id: "link-1",
        enabled: true,
        externalEmail: "org@test.com",
        userId: "org-1",
      });
      p.meetingAttendance.findMany.mockResolvedValue([]);
      p.user.findMany.mockResolvedValue([]);
      p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });
    });

    const trackedInput = (over: Record<string, unknown> = {}) => ({
      title: "Moved",
      durationMinutes: 30,
      scope: { type: "UserList" as const, participantUserIds: ["u2"] },
      startTime: "2026-09-17T16:00:00.000Z",
      editScope: "all" as const,
      occurrenceStart: "2026-09-17T15:00:00.000Z",
      occurrenceEventId: "gcal-instance-1",
      ...over,
    });

    describe("tracked meeting", () => {
      beforeEach(() => {
        vi.mocked(updateTrackedMeeting).mockResolvedValue({ ok: true });
      });

      it.each([
        ["Tracked", "gcal-master"],
        [null, "gcal-master_R20260928T130000"],
      ])("writes to Google only, never to DALI, for every scope (origin %s, id %s)", async (googleEventOrigin, externalEventId) => {
        p.scheduledMeeting.findUnique.mockResolvedValue(
          owned({ googleEventOrigin, externalEventId, participantUserIds: ["org-1", "u2"] }),
        );
        const mockCreate = p as unknown as { scheduledMeeting: { create: ReturnType<typeof vi.fn> } };
        mockCreate.scheduledMeeting.create = vi.fn();

        for (const editScope of ["this", "following", "all"] as const) {
          const res = await updateScheduledMeeting("m1", "org-1", trackedInput({ editScope }));
          expect(res).toMatchObject({ ok: true, gcalError: null });
        }

        expect(vi.mocked(updateTrackedMeeting).mock.calls.map((c) => c[0].editScope)).toEqual(["this", "following", "all"]);
        expect(mockP.meetingException.upsert).not.toHaveBeenCalled();
        expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
        expect(mockCreate.scheduledMeeting.create).not.toHaveBeenCalled();
        expect(mockPatch).not.toHaveBeenCalled();
        expect(mockNotify).not.toHaveBeenCalled();
      });

      it("passes the resolved guests and the actor to the Google write", async () => {
        p.scheduledMeeting.findUnique.mockResolvedValue(owned({ googleEventOrigin: "Tracked", guestEmails: ["old@example.edu"] }));

        await updateScheduledMeeting("m1", "org-1", trackedInput({ guestEmails: ["New@Example.edu"] }));

        expect(updateTrackedMeeting).toHaveBeenCalledWith(
          expect.objectContaining({ actorUserId: "org-1", participantUserIds: ["u2"], guestEmails: ["new@example.edu"] }),
        );
      });

      it("keeps the stored guest emails when the edit sends none", async () => {
        p.scheduledMeeting.findUnique.mockResolvedValue(owned({ googleEventOrigin: "Tracked", guestEmails: ["old@example.edu"] }));

        await updateScheduledMeeting("m1", "org-1", trackedInput());

        expect(vi.mocked(updateTrackedMeeting).mock.calls[0]![0].guestEmails).toEqual(["old@example.edu"]);
      });

      it("returns Google's refusal and changes nothing in DALI", async () => {
        p.scheduledMeeting.findUnique.mockResolvedValue(owned({ googleEventOrigin: "Tracked" }));
        vi.mocked(updateTrackedMeeting).mockResolvedValue({ ok: false, error: "BLOCKED", status: 409 });

        const res = await updateScheduledMeeting("m1", "org-1", trackedInput());

        expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
        expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
        expect(syncMeetingShares).not.toHaveBeenCalled();
      });

      it("edits a rule-less tracked meeting as the whole event for scope=following, not a 500 from the missing rule", async () => {
        p.scheduledMeeting.findUnique.mockResolvedValue(owned({ googleEventOrigin: "Tracked", recurrenceRule: null }));

        const res = await updateScheduledMeeting("m1", "org-1", trackedInput({ editScope: "following" }));

        expect(res).toMatchObject({ ok: true });
        expect(vi.mocked(updateTrackedMeeting).mock.calls[0]![0].editScope).toBe("all");
      });
    });

    it("lets a non-organizer hear 403 before the Google-owned 409", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(owned({ googleEventOrigin: "Tracked" }));

      const res = await updateScheduledMeeting("m1", "someone-else", {
        title: "Moved",
        durationMinutes: 30,
        scope: { type: "UserList", participantUserIds: ["u2"] },
        startTime: "2026-09-24T14:00:00.000Z",
      });

      expect(res).toMatchObject({ ok: false, status: 403 });
    });

    it("scope=this still patches Google for a legacy (null origin) row", async () => {
      const row = owned({ googleEventOrigin: null });
      p.scheduledMeeting.findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce(row);

      await updateScheduledMeeting("m1", "org-1", {
        title: "Moved",
        durationMinutes: 30,
        scope: { type: "UserList", participantUserIds: ["u2"] },
        startTime: "2026-09-17T16:00:00.000Z",
        editScope: "this",
        occurrenceStart: "2026-09-17T15:00:00.000Z",
        occurrenceEventId: "gcal-instance-1",
      });

      expect(mockPatch).toHaveBeenCalledWith(expect.objectContaining({ eventId: "gcal-instance-1" }));
    });

    it("scope=all on a created meeting still patches Google", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(owned({ googleEventOrigin: "Created" }));

      await updateScheduledMeeting("m1", "org-1", {
        title: "Renamed",
        durationMinutes: 30,
        scope: { type: "UserList", participantUserIds: ["u2"] },
        startTime: "2026-09-10T15:00:00.000Z",
      });

      expect(mockPatch).toHaveBeenCalledWith(expect.objectContaining({ eventId: "gcal-master" }));
    });

  });

  it("scope=following keeps filing into the master's notebook and mints no note at the cut", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue(
      meetingRow({
        recurrenceRule: "FREQ=WEEKLY;BYDAY=WE",
        participantUserIds: ["org-1", "u2"],
        scopeType: "UserList",
        scopeId: null,
        meetingType: "Other",
        meetingTypeLabel: "Sync",
        projectId: null,
        notebookId: "nb-1",
        rooms: [],
      }),
    );
    vi.mocked(loadEditableNotebook).mockResolvedValue({
      id: "nb-1",
      title: "Sync notes",
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: null,
      templatePageId: null,
    } as never);
    p.user.findMany.mockResolvedValue([]);
    const mockCreate = p as unknown as { scheduledMeeting: { create: ReturnType<typeof vi.fn> } };
    mockCreate.scheduledMeeting.create = vi.fn().mockResolvedValue({
      id: "m-new",
      ownerCalendarEmail: "org@test.com",
      externalEventId: null,
      meetingUrl: null,
    });
    p.meetingAttendance.createMany.mockResolvedValue({});

    const res = await updateScheduledMeeting("m1", "org-1", {
      title: "Sync",
      durationMinutes: 60,
      scope: { type: "UserList", participantUserIds: ["u2"] },
      startTime: "2026-09-24T14:00:00.000Z",
      editScope: "following",
      occurrenceStart: "2026-09-24T14:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    expect(loadEditableNotebook).toHaveBeenCalledWith("nb-1", "org-1");
    expect(mockCreate.scheduledMeeting.create.mock.calls[0]![0].data.notebookId).toBe("nb-1");
    expect(createNotebookTab).not.toHaveBeenCalled();
  });

  describe("scope=following and the series notebook", () => {
    const pg = prisma as unknown as { page: { updateMany: ReturnType<typeof vi.fn> } };
    const cut = "2026-09-24T14:00:00.000Z";
    const split = () =>
      updateScheduledMeeting("m1", "org-1", {
        title: "Sync",
        durationMinutes: 60,
        scope: { type: "UserList", participantUserIds: ["u2"] },
        startTime: cut,
        editScope: "following",
        occurrenceStart: cut,
      });

    beforeEach(() => {
      p.scheduledMeeting.findUnique.mockResolvedValue(
        meetingRow({
          recurrenceRule: "FREQ=WEEKLY;BYDAY=TH",
          participantUserIds: ["org-1", "u2"],
          scopeType: "UserList",
          scopeId: null,
          meetingType: "Other",
          meetingTypeLabel: "Sync",
          projectId: null,
          notebookId: "nb-1",
          rooms: [],
        }),
      );
      p.user.findMany.mockResolvedValue([]);
      (p as unknown as { scheduledMeeting: { create: ReturnType<typeof vi.fn> } }).scheduledMeeting.create = vi
        .fn()
        .mockResolvedValue({ id: "m-new", ownerCalendarEmail: "org@test.com", externalEventId: null, meetingUrl: null });
      p.meetingAttendance.createMany.mockResolvedValue({});
      pg.page.updateMany.mockResolvedValue({ count: 0 });
    });

    it("splits cleanly, keeps the old series' notebook, and files the new one nowhere when the notebook is in Trash", async () => {
      vi.mocked(loadEditableNotebook).mockRejectedValueOnce(new NotebookError("Notebook not found", 404));

      const res = await split();

      expect(res.ok).toBe(true);
      expect(p.scheduledMeeting.update).toHaveBeenCalledTimes(1);
      expect(p.scheduledMeeting.update.mock.calls[0][0].data).toEqual({
        recurrenceRule: expect.stringContaining("UNTIL="),
      });
      const created = (p as any).scheduledMeeting.create.mock.calls[0][0].data;
      expect(created.notebookId).toBeNull();
      expect(createNotebookTab).not.toHaveBeenCalled();
    });

    it("rethrows anything that is not a notebook problem, before touching the old series", async () => {
      vi.mocked(loadEditableNotebook).mockRejectedValueOnce(new Error("db down"));

      await expect(split()).rejects.toThrow("db down");
      expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
    });

    const raw = () => vi.mocked(prisma.$executeRawUnsafe).mock.calls;
    const pageMove = () => raw().find(([sql]) => String(sql).includes('UPDATE "Page"'));

    it("hands every occurrence row at and after the cut to the new series, so none is minted twice", async () => {
      vi.mocked(loadEditableNotebook).mockResolvedValueOnce({ id: "nb-1" } as never);

      await split();

      const moved = raw().map(([sql]) => String(sql).match(/UPDATE "(\w+)"/)![1]);
      expect(moved).toEqual([
        "MeetingAttendance",
        "MeetingAttendanceChange",
        "MeetingExcuseRequest",
        "TimeEntry",
        "MeetingRecording",
        "MeetingReminderLog",
        "Notification",
        "DisplayScanSession",
        "MeetingException",
        "Page",
      ]);
      expect(pageMove()!.slice(1)).toEqual(["m-new", "0 milliseconds", "m1", cut]);
      expect(syncMeetingShares).toHaveBeenCalledWith("m1");
      expect(syncMeetingShares).toHaveBeenCalledWith("m-new");
    });

    it("starts the new series at the new time and keys the moved rows to its first occurrence", async () => {
      vi.mocked(loadEditableNotebook).mockResolvedValueOnce({ id: "nb-1" } as never);
      const moved = "2026-09-24T16:00:00.000Z";

      await updateScheduledMeeting("m1", "org-1", {
        title: "Sync",
        durationMinutes: 60,
        scope: { type: "UserList", participantUserIds: ["u2"] },
        startTime: moved,
        editScope: "following",
        occurrenceStart: cut,
      });

      expect((p as any).scheduledMeeting.create.mock.calls[0][0].data.selectedAt).toEqual(new Date(moved));
      expect(pageMove()!.slice(1)).toEqual(["m-new", `${2 * 3_600_000} milliseconds`, "m1", cut]);
    });

    it("keeps the series pattern when the clicked occurrence was already moved and the time is left alone", async () => {
      vi.mocked(loadEditableNotebook).mockResolvedValueOnce({ id: "nb-1" } as never);
      const shown = "2026-09-24T18:00:00.000Z";
      vi.mocked(prisma.meetingException.findUnique).mockResolvedValue({ overrideStart: new Date(shown) } as never);

      await updateScheduledMeeting("m1", "org-1", {
        title: "Sync",
        durationMinutes: 60,
        scope: { type: "UserList", participantUserIds: ["u2"] },
        startTime: shown,
        editScope: "following",
        occurrenceStart: cut,
      });

      expect((p as any).scheduledMeeting.create.mock.calls[0][0].data.selectedAt).toEqual(new Date(cut));
      expect(pageMove()!.slice(1)).toEqual(["m-new", "0 milliseconds", "m1", cut]);
    });

    it("carries attendance mode, the record prompt opt-out and the Meet link to the new series", async () => {
      vi.mocked(loadEditableNotebook).mockResolvedValueOnce({ id: "nb-1" } as never);
      p.scheduledMeeting.findUnique.mockResolvedValue(
        meetingRow({
          recurrenceRule: "FREQ=WEEKLY;BYDAY=TH",
          participantUserIds: ["org-1", "u2"],
          attendanceMode: "SelfCheckIn",
          recordPrompt: false,
          videoProvider: "GoogleMeet",
          meetingType: "Other",
          meetingTypeLabel: "Sync",
          notebookId: "nb-1",
          rooms: [],
        }),
      );

      await split();

      const created = (p as any).scheduledMeeting.create.mock.calls[0][0].data;
      expect(created).toMatchObject({ attendanceMode: "SelfCheckIn", recordPrompt: false });
    });

    it("asks Google for a Meet link on the new series when the old one had one", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(
        meetingRow({
          externalEventId: "gcal-master",
          organizerCalendarLinkId: "link-1",
          organizerCalendarId: "cal-1",
          recurrenceRule: "FREQ=WEEKLY;BYDAY=TH",
          participantUserIds: ["org-1", "u2"],
          videoProvider: "GoogleMeet",
          rooms: [],
        }),
      );
      p.userCalendarLink.findUnique.mockResolvedValue({ id: "link-1", enabled: true, externalEmail: "org@test.com", userId: "org-1" });
      p.user.findMany.mockResolvedValue([
        { id: "org-1", firstName: "Org", lastName: "One", daliEmail: "org@test.com", dartmouthEmail: null },
        { id: "u2", firstName: "U", lastName: "Two", daliEmail: "u2@test.com", dartmouthEmail: null },
      ]);
      p.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });
      vi.mocked(createGoogleCalendarEvent).mockResolvedValue({ eventId: "gcal-new", iCalUID: "u", htmlLink: null, meetUrl: null });

      await split();

      expect(createGoogleCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({ addMeet: true }));
    });

    it("leaves the old series untouched when the new one can't be created", async () => {
      vi.mocked(loadEditableNotebook).mockResolvedValueOnce({ id: "nb-1" } as never);
      (p as any).scheduledMeeting.create = vi.fn().mockRejectedValue(new Error("db down"));

      await expect(split()).rejects.toThrow("db down");

      expect(p.scheduledMeeting.update).not.toHaveBeenCalled();
      expect(raw()).toHaveLength(0);
      expect(patchGoogleCalendarEvent).not.toHaveBeenCalled();
    });

    it("creates the new series before it truncates the old one", async () => {
      vi.mocked(loadEditableNotebook).mockResolvedValueOnce({ id: "nb-1" } as never);

      await split();

      expect((p as any).scheduledMeeting.create.mock.invocationCallOrder[0]).toBeLessThan(
        p.scheduledMeeting.update.mock.invocationCallOrder[0],
      );
    });

    it("cancels the new series and rethrows when the old one can't be truncated", async () => {
      vi.mocked(loadEditableNotebook).mockResolvedValueOnce({ id: "nb-1" } as never);
      p.scheduledMeeting.update.mockRejectedValueOnce(new Error("db down"));

      await expect(split()).rejects.toThrow("db down");

      expect(p.scheduledMeeting.update).toHaveBeenLastCalledWith({ where: { id: "m-new" }, data: { status: "Cancelled", cancelReason: "CancelledInDali" } });
    });

    it("treats a split on a one-off as an edit of the whole meeting instead of inventing a weekly series", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(meetingRow({ recurrenceRule: null, rooms: [] }));
      p.meetingAttendance.findMany.mockResolvedValue([]);

      const res = await split();

      expect(res.ok).toBe(true);
      expect((p as any).scheduledMeeting.create).not.toHaveBeenCalled();
      expect(p.scheduledMeeting.update.mock.calls[0][0].data.recurrenceRule).toBeNull();
      expect(p.scheduledMeeting.update.mock.calls[0][0].data.title).toBe("Sync");
    });

    it("refuses to split a rule it can't cut, before creating anything", async () => {
      p.scheduledMeeting.findUnique.mockResolvedValue(
        meetingRow({ recurrenceRule: "BYDAY=TH", participantUserIds: ["org-1", "u2"], rooms: [] }),
      );

      const res = await split();

      expect(res).toEqual({ ok: false, error: "This meeting's repeat rule can't be split", status: 400 });
      expect((p as any).scheduledMeeting.create).not.toHaveBeenCalled();
    });
  });
});

describe("trackExternalEventAsMeeting", () => {
  const GOOGLE_EVENT = {
    id: "gcal-evt-1",
    iCalUID: "gcal-evt-1@google.com",
    summary: "  All-hands  ",
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
    startIso: "2026-09-15T18:00:00.000Z",
    startDate: null,
    endIso: "2026-09-15T19:30:00.000Z",
    endDate: null,
    location: "Baker 101",
    description: "Weekly all-hands",
    attendeeEmails: ["ally@dali.dartmouth.edu", "outsider@example.com"],
    viewerInvited: false,
    organizerEmail: null as string | null,
    creatorEmail: null as string | null,
    status: "confirmed" as string | null,
  };

  const masterView = (id: string, over: Partial<GoogleEventView> = {}): GoogleEventView => ({
    id,
    iCalUID: GOOGLE_EVENT.iCalUID,
    etag: null,
    status: "confirmed",
    updated: null,
    summary: "All-hands",
    location: null,
    description: null,
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
    recurringEventId: null,
    start: new Date("2026-09-01T18:00:00.000Z"),
    end: new Date("2026-09-01T19:30:00.000Z"),
    allDay: false,
    timeZone: "America/New_York",
    originalStart: null,
    organizerEmail: "boss@example.edu",
    organizerSelf: false,
    creatorEmail: null,
    guestsCanModify: false,
    continuation: null,
    attendeeEmails: null,
    optionalAttendeeEmails: null,
    ...over,
  });

  function arrange(
    over: {
      core?: boolean;
      general?: boolean;
      event?: Partial<typeof GOOGLE_EVENT>;
      master?: Partial<GoogleEventView>;
    } = {},
  ) {
    vi.mocked(readEventForLink).mockImplementation(async (o) => masterView(o.eventId ?? "gcal-evt-1", over.master));
    vi.mocked(isCore).mockResolvedValue(over.core ?? true);
    vi.mocked(isGeneralCalendarEvent).mockReturnValue(over.general ?? true);
    vi.mocked(getGoogleEvent).mockResolvedValue({ ...GOOGLE_EVENT, ...over.event });
    const p = mockPrisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
    p.userCalendarLink!.findUnique.mockResolvedValue({
      id: "link-1",
      userId: "core-1",
      externalEmail: "core@dali.dartmouth.edu",
    });
    p.scheduledMeeting!.findFirst.mockResolvedValue(null);
    p.scheduledMeeting!.findMany.mockResolvedValue([]);
    p.scheduledMeeting!.create.mockImplementation(async (a: { data: unknown }) => ({
      id: "m-new",
      ...(a.data as object),
    }));
    p.user!.findMany.mockResolvedValue([{ id: "u-ally" }]);
    p.meetingAttendance!.createMany.mockResolvedValue({ count: 2 });
    return p;
  }

  const input = {
    actorId: "core-1",
    eventId: "gcal-evt-1",
    linkId: "link-1",
    calendarId: "dali@dartmouth.edu",
  };

  it("refuses someone who is neither Core nor on the event", async () => {
    arrange({ core: false });
    expect(await trackExternalEventAsMeeting(input)).toEqual({
      ok: false,
      error: "Only someone on this event can track it in DALI",
      status: 403,
    });
  });

  it("lets a non-Core member track an event they're on, visible to its guests only", async () => {
    const p = arrange({ core: false, general: false, event: { viewerInvited: true } });

    const res = await trackExternalEventAsMeeting(input);

    expect(res.ok).toBe(true);
    expect(p.scheduledMeeting!.create.mock.calls[0][0].data.scopeType).toBe("UserList");
  });

  it("binds the meeting to the Google event, with title and duration from Google", async () => {
    const p = arrange();

    const res = await trackExternalEventAsMeeting(input);

    expect(res.ok).toBe(true);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.created",
      entityId: "m-new",
      actor: { kind: "member", userId: "core-1" },
      data: { source: "tracked_external", recurring: true, projectId: null },
    });
    const data = p.scheduledMeeting!.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizerId: "core-1",
      title: "All-hands",
      durationMinutes: 90,
      scopeType: "None",
      status: "Confirmed",
      externalEventId: "gcal-evt-1",
      recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
    });
  });

  describe("storing the real series", () => {
    it("reads the master and stores its start, duration, rule, uid and organizer", async () => {
      const p = arrange({ master: { iCalUID: "master@google.com" } });

      await trackExternalEventAsMeeting({
        ...input,
        eventId: "gcal-master_20260922T180000Z",
        recurringEventId: "gcal-master",
      });

      expect(readEventForLink).toHaveBeenCalledWith({
        linkId: "link-1",
        calendarId: "dali@dartmouth.edu",
        eventId: "gcal-master",
        iCalUID: "gcal-evt-1@google.com",
      });
      expect(p.scheduledMeeting!.create.mock.calls[0][0].data).toMatchObject({
        externalEventId: "gcal-master",
        iCalUID: "master@google.com",
        selectedAt: new Date("2026-09-01T18:00:00.000Z"),
        durationMinutes: 90,
        recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
        googleOrganizerEmail: "boss@example.edu",
        googleEventOrigin: "Tracked",
        organizerId: "core-1",
      });
    });

    it("takes the RRULE line when an EXDATE line comes first and stores EXDATEs as cancelled exceptions", async () => {
      const p = arrange({
        master: {
          recurrence: ["EXDATE;TZID=America/New_York:20260915T140000", "RRULE:FREQ=WEEKLY;BYDAY=TU"],
        },
      });

      await trackExternalEventAsMeeting({ ...input, recurringEventId: "gcal-master" });

      const data = p.scheduledMeeting!.create.mock.calls[0][0].data;
      expect(data.recurrenceRule).toBe("FREQ=WEEKLY;BYDAY=TU");
      expect(data.exceptions).toEqual({
        create: [{ originalStart: new Date("2026-09-15T18:00:00.000Z"), cancelled: true }],
      });
    });

    it("writes no exceptions when the master has no EXDATEs", async () => {
      const p = arrange();

      await trackExternalEventAsMeeting({ ...input, recurringEventId: "gcal-master" });

      expect(p.scheduledMeeting!.create.mock.calls[0][0].data.exceptions).toBeUndefined();
    });

    it("seeds attendance at the occurrence the viewer opened", async () => {
      const p = arrange();

      await trackExternalEventAsMeeting({
        ...input,
        eventId: "gcal-master_20260915T180000Z",
        recurringEventId: "gcal-master",
      });

      expect(p.meetingAttendance!.createMany.mock.calls[0][0].data[0].occurrenceStart).toEqual(
        new Date("2026-09-15T18:00:00.000Z"),
      );
    });

    it.each([
      ["an all-day series", { allDay: true }],
      ["an RDATE series", { recurrence: ["RRULE:FREQ=WEEKLY", "RDATE:20261201T190000Z"] }],
      ["a series outside Eastern time", { timeZone: "America/Los_Angeles" }],
    ])("keeps %s as a one-off keyed to the opened occurrence", async (_, master) => {
      const p = arrange({ master });

      await trackExternalEventAsMeeting({ ...input, recurringEventId: "gcal-master" });

      expect(p.scheduledMeeting!.create.mock.calls[0][0].data).toMatchObject({
        externalEventId: "gcal-master",
        recurrenceRule: null,
        selectedAt: new Date("2026-09-15T18:00:00.000Z"),
        durationMinutes: 90,
        googleOrganizerEmail: "boss@example.edu",
      });
    });

    it("does not read a master for an event that does not repeat", async () => {
      const p = arrange({ event: { recurrence: [] } });

      await trackExternalEventAsMeeting(input);

      expect(readEventForLink).not.toHaveBeenCalled();
      expect(p.scheduledMeeting!.create.mock.calls[0][0].data).toMatchObject({
        recurrenceRule: null,
        googleOrganizerEmail: null,
      });
    });

    it("fails without a row when the series master can't be read", async () => {
      const p = arrange();
      vi.mocked(readEventForLink).mockRejectedValue(new Error("boom"));

      expect(await trackExternalEventAsMeeting({ ...input, recurringEventId: "gcal-master" })).toEqual({
        ok: false,
        error: "Couldn't read that event from Google",
        status: 502,
      });
      expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
    });

    it("resolves a second track of the same series to the existing row", async () => {
      const p = arrange();
      p.scheduledMeeting!.findMany.mockResolvedValue([
        {
          id: "m-live",
          organizerId: "core-1",
          participantUserIds: [],
          externalEventId: "gcal-master",
          iCalUID: "gcal-evt-1@google.com",
          continuesFromId: null,
          selectedAt: new Date("2026-09-01T18:00:00.000Z"),
          recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
        },
      ]);

      const res = await trackExternalEventAsMeeting({
        ...input,
        eventId: "gcal-master_20261013T180000Z",
        recurringEventId: "gcal-master",
      });

      expect(res).toEqual({ ok: true, meeting: { id: "m-live" } });
      expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
      expect(createContinuationRow).not.toHaveBeenCalled();
    });

    it("resolves an occurrence to the continuation row that owns it", async () => {
      const p = arrange();
      const row = (id: string, selectedAt: string, continuesFromId: string | null) => ({
        id,
        organizerId: "core-1",
        participantUserIds: [],
        externalEventId: id === "m-old" ? null : "gcal-master",
        iCalUID: "gcal-evt-1@google.com",
        continuesFromId,
        selectedAt: new Date(selectedAt),
        recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
      });
      p.scheduledMeeting!.findMany.mockResolvedValue([
        row("m-old", "2026-09-01T18:00:00.000Z", null),
        row("m-new", "2026-10-06T17:00:00.000Z", "m-old"),
      ]);

      const res = await trackExternalEventAsMeeting({
        ...input,
        eventId: "gcal-master_20260915T180000Z",
        recurringEventId: "gcal-master",
      });

      expect(res).toEqual({ ok: true, meeting: { id: "m-old" } });
    });
  });

  it("stores the event's iCalUID, so the grid matches it by the stable key", async () => {
    const p = arrange();

    await trackExternalEventAsMeeting(input);

    expect(p.scheduledMeeting!.create.mock.calls[0][0].data.iCalUID).toBe("gcal-evt-1@google.com");
  });

  it("finds an existing meeting by iCalUID as well as by event id", async () => {
    const p = arrange();

    await trackExternalEventAsMeeting({ ...input, recurringEventId: "gcal-master" });

    expect(p.scheduledMeeting!.findMany.mock.calls[0][0].where).toEqual({
      status: { not: "Cancelled" },
      OR: [{ externalEventId: "gcal-master" }, { iCalUID: "gcal-evt-1@google.com" }],
    });
  });

  describe("split series lineage", () => {
    const BASE = "6b1uc1q7omn5duodshtuoohpts";
    const SPLIT = `${BASE}_R20260928T130000`;
    const SPLIT_UID = `${SPLIT}@google.com`;
    const parentRow = (over: Record<string, unknown> = {}) => ({
      id: "m-parent",
      organizerId: "someone-else",
      participantUserIds: ["core-1"],
      externalEventId: BASE,
      iCalUID: `${BASE}@google.com`,
      continuesFromId: null,
      selectedAt: new Date("2026-09-14T13:00:00.000Z"),
      recurrenceRule: "FREQ=WEEKLY;BYDAY=MO",
      ...over,
    });
    const splitMaster = {
      iCalUID: SPLIT_UID,
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"],
      start: new Date("2026-09-28T13:00:00.000Z"),
      end: new Date("2026-09-28T14:00:00.000Z"),
    };
    const trackSplit = () =>
      trackExternalEventAsMeeting({ ...input, eventId: `${SPLIT}_20261019T130000Z`, recurringEventId: SPLIT });

    it("also looks for the base, the parent's siblings and the base iCalUID of a split", async () => {
      const p = arrange({ event: { id: `${BASE}_20261019T130000Z`, iCalUID: SPLIT_UID }, master: splitMaster });

      await trackSplit();

      expect(p.scheduledMeeting!.findMany.mock.calls[0][0].where).toEqual({
        status: { not: "Cancelled" },
        OR: [
          { externalEventId: SPLIT },
          { externalEventId: BASE },
          { externalEventId: { startsWith: `${BASE}_R` } },
          { iCalUID: SPLIT_UID },
          { iCalUID: `${BASE}@google.com` },
          { iCalUID: { startsWith: `${BASE}_R` } },
        ],
      });
    });

    it("joins the parent's lineage as a continuation instead of minting a sibling", async () => {
      const p = arrange({ event: { iCalUID: SPLIT_UID, viewerInvited: true }, master: splitMaster });
      p.scheduledMeeting!.findMany.mockResolvedValue([parentRow()]);
      p.scheduledMeeting!.findFirst.mockResolvedValue(null);
      p.scheduledMeeting!.findUnique.mockResolvedValue({ id: "m-parent", organizerId: "someone-else", participantUserIds: ["core-1"] });
      vi.mocked(createContinuationRow).mockResolvedValue({ id: "m-cont", holdMove: null });

      const res = await trackSplit();

      expect(res).toEqual({ ok: true, meeting: { id: "m-cont" } });
      expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
      expect(createContinuationRow).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          parentId: "m-parent",
          cut: new Date("2026-09-28T13:00:00.000Z"),
          shiftMs: 0,
          parentRule: expect.stringContaining("FREQ=WEEKLY;BYDAY=MO;UNTIL=20260928T125959Z"),
          transferred: false,
          fold: false,
          actor: { kind: "member", userId: "core-1" },
          spec: expect.objectContaining({
            externalEventId: SPLIT,
            iCalUID: SPLIT_UID,
            selectedAt: new Date("2026-09-28T13:00:00.000Z"),
            durationMinutes: 60,
            recurrenceRule: "FREQ=WEEKLY;BYDAY=MO",
            googleOrganizerEmail: "boss@example.edu",
          }),
        }),
      );
    });

    it("joins through a sibling split when the parent is further back", async () => {
      const p = arrange({
        event: { iCalUID: SPLIT_UID },
        master: { ...splitMaster, start: new Date("2026-10-12T13:00:00.000Z"), end: new Date("2026-10-12T14:00:00.000Z") },
      });
      p.scheduledMeeting!.findMany.mockResolvedValue([
        parentRow(),
        parentRow({
          id: "m-sibling",
          externalEventId: `${BASE}_R20260928T130000`.replace("0928", "0921"),
          iCalUID: `${BASE}_R20260921T130000@google.com`,
          selectedAt: new Date("2026-09-21T13:00:00.000Z"),
        }),
      ]);
      p.scheduledMeeting!.findUnique.mockResolvedValue({ id: "m-sibling", organizerId: "core-1", participantUserIds: [] });
      vi.mocked(createContinuationRow).mockResolvedValue({ id: "m-cont", holdMove: null });

      await trackSplit();

      expect(createContinuationRow).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ parentId: "m-sibling" }));
    });

    it("adds the actor to the continuation when the lineage did not have them", async () => {
      const p = arrange({ event: { iCalUID: SPLIT_UID }, master: splitMaster });
      p.scheduledMeeting!.findMany.mockResolvedValue([parentRow({ participantUserIds: [] })]);
      p.scheduledMeeting!.findUnique.mockResolvedValue({ id: "m-parent", organizerId: "someone-else", participantUserIds: [] });
      vi.mocked(createContinuationRow).mockResolvedValue({ id: "m-cont", holdMove: null });

      await trackSplit();

      expect(p.scheduledMeeting!.update).toHaveBeenCalledWith({
        where: { id: "m-cont" },
        data: { participantUserIds: { push: "core-1" } },
      });
    });

    it("stores the split's EXDATEs on the continuation", async () => {
      const p = arrange({
        event: { iCalUID: SPLIT_UID },
        master: { ...splitMaster, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO", "EXDATE;TZID=America/New_York:20261012T090000"] },
      });
      p.scheduledMeeting!.findMany.mockResolvedValue([parentRow()]);
      p.scheduledMeeting!.findUnique.mockResolvedValue({ id: "m-parent", organizerId: "core-1", participantUserIds: [] });
      vi.mocked(createContinuationRow).mockResolvedValue({ id: "m-cont", holdMove: null });
      const created = vi.fn().mockResolvedValue({ count: 1 });
      (prisma as unknown as { meetingException: Record<string, unknown> }).meetingException.createMany = created;

      await trackSplit();

      expect(created).toHaveBeenCalledWith({
        data: [{ scheduledMeetingId: "m-cont", originalStart: new Date("2026-10-12T13:00:00.000Z"), cancelled: true }],
        skipDuplicates: true,
      });
    });

    it("resolves to the live row when another request already adopted the split", async () => {
      const p = arrange({ event: { iCalUID: SPLIT_UID }, master: splitMaster });
      p.scheduledMeeting!.findMany.mockResolvedValue([parentRow()]);
      p.scheduledMeeting!.findFirst.mockResolvedValue({ id: "m-raced" });

      const res = await trackSplit();

      expect(res).toEqual({ ok: true, meeting: { id: "m-raced" } });
      expect(createContinuationRow).not.toHaveBeenCalled();
    });

    it("returns the parent lineage when it has no rule to cut", async () => {
      const p = arrange({ event: { iCalUID: SPLIT_UID, viewerInvited: true }, master: splitMaster });
      p.scheduledMeeting!.findMany.mockResolvedValue([parentRow({ recurrenceRule: null })]);

      const res = await trackSplit();

      expect(res).toMatchObject({ ok: true, meeting: { id: "m-parent" } });
      expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
      expect(createContinuationRow).not.toHaveBeenCalled();
    });

    it("returns the lineage when the split is a kind that stays one-off", async () => {
      const p = arrange({ event: { iCalUID: SPLIT_UID }, master: { ...splitMaster, timeZone: "America/Los_Angeles" } });
      p.scheduledMeeting!.findMany.mockResolvedValue([parentRow()]);

      const res = await trackSplit();

      expect(res).toMatchObject({ ok: true, meeting: { id: "m-parent" } });
      expect(createContinuationRow).not.toHaveBeenCalled();
    });

    it("prefers the row bound to the split itself over joining the lineage", async () => {
      const p = arrange({ event: { iCalUID: SPLIT_UID }, master: splitMaster });
      p.scheduledMeeting!.findMany.mockResolvedValue([
        parentRow({ organizerId: "core-1" }),
        parentRow({ id: "m-split", organizerId: "core-1", externalEventId: SPLIT, iCalUID: SPLIT_UID }),
      ]);

      const res = await trackSplit();

      expect(res).toMatchObject({ ok: true, meeting: { id: "m-split" } });
      expect(createContinuationRow).not.toHaveBeenCalled();
    });

    it("does not treat a sibling split as the row for the parent series itself", async () => {
      const p = arrange({
        event: { id: `${BASE}_20260921T130000Z`, iCalUID: `${BASE}@google.com` },
        master: { iCalUID: `${BASE}@google.com` },
      });
      p.scheduledMeeting!.findMany.mockResolvedValue([]);

      await trackExternalEventAsMeeting({ ...input, eventId: `${BASE}_20260921T130000Z`, recurringEventId: BASE });

      expect(p.scheduledMeeting!.findMany.mock.calls[0][0].where.OR).toEqual([
        { externalEventId: BASE },
        { iCalUID: `${BASE}@google.com` },
      ]);
    });
  });

  describe("re-tracking a stopped meeting", () => {
    const STOPPED = { id: "m-old", organizerId: "core-1", participantUserIds: [] as string[] };

    it("looks only for a Stopped tracked row, never a folded or deleted one", async () => {
      const p = arrange();

      await trackExternalEventAsMeeting(input);

      expect(p.scheduledMeeting!.findFirst.mock.calls[0][0].where).toMatchObject({
        status: "Cancelled",
        cancelReason: "Stopped",
        googleEventOrigin: "Tracked",
        OR: [{ externalEventId: "gcal-evt-1" }, { iCalUID: "gcal-evt-1@google.com" }],
      });
    });

    it("re-opens the stopped row instead of minting a new one", async () => {
      const p = arrange();
      p.scheduledMeeting!.findFirst.mockResolvedValue(STOPPED);
      p.scheduledMeeting!.update.mockResolvedValue({ id: "m-old", selectedAt: null, createdAt: new Date(), participantUserIds: [], organizerId: "core-1" });

      const res = await trackExternalEventAsMeeting(input);

      expect(res).toEqual({ ok: true, meeting: { id: "m-old" } });
      expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
      expect(p.scheduledMeeting!.update).toHaveBeenCalledWith({
        where: { id: "m-old" },
        data: {
          status: "Confirmed",
          cancelReason: null,
          externalEventId: "gcal-evt-1",
          organizerCalendarLinkId: "link-1",
          organizerCalendarId: "dali@dartmouth.edu",
          ownerCalendarEmail: "core@dali.dartmouth.edu",
        },
      });
    });

    it("adds the actor to the roster when they weren't on the stopped row", async () => {
      const p = arrange();
      p.scheduledMeeting!.findFirst.mockResolvedValue({ ...STOPPED, organizerId: "someone-else" });
      p.scheduledMeeting!.update.mockResolvedValue({ id: "m-old", selectedAt: null, createdAt: new Date(), participantUserIds: ["core-1"], organizerId: "someone-else" });

      await trackExternalEventAsMeeting(input);

      expect(p.scheduledMeeting!.update.mock.calls[0][0].data.participantUserIds).toEqual({ push: "core-1" });
    });

    it("does not look for a stopped row when a live one already exists", async () => {
      const p = arrange();
      p.scheduledMeeting!.findMany.mockResolvedValue([
        { id: "m-live", organizerId: "core-1", participantUserIds: [], externalEventId: "gcal-evt-1", iCalUID: null },
      ]);

      const res = await trackExternalEventAsMeeting(input);

      expect(res).toMatchObject({ ok: true, meeting: { id: "m-live" } });
      expect(p.scheduledMeeting!.findFirst).not.toHaveBeenCalled();
    });
  });

  it("marks the meeting Tracked and stores the calendar it lives on", async () => {
    const p = arrange();

    await trackExternalEventAsMeeting(input);

    expect(p.scheduledMeeting!.create.mock.calls[0][0].data).toMatchObject({
      googleEventOrigin: "Tracked",
      organizerCalendarId: "dali@dartmouth.edu",
    });
  });

  it("matches by event id alone when Google returns no iCalUID", async () => {
    const p = arrange({ event: { iCalUID: null as unknown as string }, master: { iCalUID: null } });

    await trackExternalEventAsMeeting(input);

    expect(p.scheduledMeeting!.findMany.mock.calls[0][0].where).toEqual({
      status: { not: "Cancelled" },
      OR: [{ externalEventId: "gcal-evt-1" }],
    });
  });

  it("returns a DALI meeting already pushed to Google under a different event id instead of tracking a second", async () => {
    const p = arrange({ event: { viewerInvited: true } });
    p.scheduledMeeting!.findMany.mockResolvedValue([{
      id: "m-dali-series",
      organizerId: "someone-else",
      participantUserIds: ["core-1"],
    }]);

    const res = await trackExternalEventAsMeeting(input);

    expect(res).toMatchObject({ ok: true, meeting: { id: "m-dali-series" } });
    expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
  });

  it("prefers the meeting bound to the split series itself over its parent lineage", async () => {
    const p = arrange({ event: { iCalUID: "base_R20260928T130000@google.com" } });
    p.scheduledMeeting!.findMany.mockResolvedValue([
      { id: "m-parent", organizerId: "core-1", participantUserIds: [], externalEventId: "base", iCalUID: "base@google.com" },
      {
        id: "m-split",
        organizerId: "core-1",
        participantUserIds: [],
        externalEventId: "base_R20260928T130000",
        iCalUID: "base_R20260928T130000@google.com",
      },
    ]);

    const res = await trackExternalEventAsMeeting({ ...input, recurringEventId: "base_R20260928T130000" });

    expect(res).toMatchObject({ ok: true, meeting: { id: "m-split" } });
  });

  it("falls back to the parent lineage when only it exists", async () => {
    const p = arrange({ event: { iCalUID: "base_R20260928T130000@google.com" } });
    p.scheduledMeeting!.findMany.mockResolvedValue([
      { id: "m-parent", organizerId: "core-1", participantUserIds: [], externalEventId: "base", iCalUID: "base@google.com" },
    ]);

    const res = await trackExternalEventAsMeeting({ ...input, recurringEventId: "base_R20260928T130000" });

    expect(res).toMatchObject({ ok: true, meeting: { id: "m-parent" } });
    expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
  });

  it("binds a series to its master, so every occurrence finds the one meeting", async () => {
    const p = arrange();

    await trackExternalEventAsMeeting({ ...input, recurringEventId: "gcal-master" });

    expect(p.scheduledMeeting!.create.mock.calls[0][0].data.externalEventId).toBe("gcal-master");
  });

  it("seeds the roster from Google's guests, resolved to members, plus the actor", async () => {
    const p = arrange();

    await trackExternalEventAsMeeting(input);

    // outsider@example.com resolves to nobody and is simply absent.
    expect(p.scheduledMeeting!.create.mock.calls[0][0].data.participantUserIds).toEqual(["u-ally"]);
    expect(p.meetingAttendance!.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          {
            scheduledMeetingId: "m-new",
            occurrenceStart: new Date("2026-09-15T18:00:00.000Z"),
            userId: "u-ally",
          },
          {
            scheduledMeetingId: "m-new",
            occurrenceStart: new Date("2026-09-15T18:00:00.000Z"),
            userId: "core-1",
          },
        ],
        skipDuplicates: true,
      }),
    );
  });

  it("never re-pushes the event to Google or re-invites its guests", async () => {
    arrange();

    await trackExternalEventAsMeeting(input);

    expect(createGoogleCalendarEvent).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("puts the Google organizer on the roster even when Google doesn't list them as a guest", async () => {
    const p = arrange({ event: { organizerEmail: "Organizer@dali.dartmouth.edu" } });

    await trackExternalEventAsMeeting(input);

    const where = p.user!.findMany.mock.calls[0][0].where as {
      OR: [{ daliEmail: { in: string[] } }, { dartmouthEmail: { in: string[] } }];
    };
    expect(where.OR[0].daliEmail.in).toEqual(
      expect.arrayContaining([
        "organizer@dali.dartmouth.edu",
        "ally@dali.dartmouth.edu",
        "outsider@example.com",
      ]),
    );
    expect(where.OR[0].daliEmail.in).toHaveLength(3);
    expect(where.OR[1].dartmouthEmail.in).toEqual(where.OR[0].daliEmail.in);
  });

  it("does not duplicate an organizer who is also a guest", async () => {
    const p = arrange({ event: { organizerEmail: "ally@dali.dartmouth.edu" } });

    await trackExternalEventAsMeeting(input);

    const where = p.user!.findMany.mock.calls[0][0].where as {
      OR: [{ daliEmail: { in: string[] } }, { dartmouthEmail: { in: string[] } }];
    };
    expect(where.OR[0].daliEmail.in).toEqual(["ally@dali.dartmouth.edu", "outsider@example.com"]);
  });

  it("returns the existing meeting without re-adding it when the actor is already its organizer", async () => {
    const p = arrange();
    p.scheduledMeeting!.findMany.mockResolvedValue([{
      id: "m-existing",
      organizerId: "core-1",
      participantUserIds: [],
    }]);

    const res = await trackExternalEventAsMeeting(input);

    expect(res).toMatchObject({ ok: true, meeting: { id: "m-existing" } });
    expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
    expect(p.scheduledMeeting!.update).not.toHaveBeenCalled();
  });

  it("returns the existing meeting without re-adding it when the actor is already a participant", async () => {
    const p = arrange();
    p.scheduledMeeting!.findMany.mockResolvedValue([{
      id: "m-existing",
      organizerId: "someone-else",
      participantUserIds: ["core-1"],
    }]);

    const res = await trackExternalEventAsMeeting(input);

    expect(res).toMatchObject({ ok: true, meeting: { id: "m-existing" } });
    expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
    expect(p.scheduledMeeting!.update).not.toHaveBeenCalled();
  });

  it("joins the actor to an already-tracked event's roster when Google says they're on it", async () => {
    const p = arrange({ event: { viewerInvited: true } });
    p.scheduledMeeting!.findMany.mockResolvedValue([{
      id: "m-existing",
      organizerId: "someone-else",
      participantUserIds: [],
    }]);
    p.scheduledMeeting!.update.mockResolvedValue({
      id: "m-existing",
      organizerId: "someone-else",
      participantUserIds: ["core-1"],
      selectedAt: new Date("2026-09-15T18:00:00.000Z"),
      createdAt: new Date("2026-09-01T00:00:00.000Z"),
    });
    p.meetingAttendance!.findFirst.mockResolvedValue({ id: "att-1" });

    const res = await trackExternalEventAsMeeting(input);

    expect(p.scheduledMeeting!.update).toHaveBeenCalledWith({
      where: { id: "m-existing" },
      data: { participantUserIds: { push: "core-1" } },
    });
    expect(syncMeetingShares).toHaveBeenCalledWith("m-existing");
    expect(p.meetingAttendance!.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            scheduledMeetingId: "m-existing",
            occurrenceStart: new Date("2026-09-15T18:00:00.000Z"),
            userId: "core-1",
          }),
        ]),
      }),
    );
    expect(res).toEqual({ ok: true, meeting: { id: "m-existing" } });
  });

  it("joins the actor to the roster without seeding attendance when the meeting has none yet", async () => {
    const p = arrange({ event: { viewerInvited: true } });
    p.scheduledMeeting!.findMany.mockResolvedValue([{
      id: "m-existing",
      organizerId: "someone-else",
      participantUserIds: [],
    }]);
    p.scheduledMeeting!.update.mockResolvedValue({
      id: "m-existing",
      organizerId: "someone-else",
      participantUserIds: ["core-1"],
      selectedAt: new Date("2026-09-15T18:00:00.000Z"),
      createdAt: new Date("2026-09-01T00:00:00.000Z"),
    });
    p.meetingAttendance!.findFirst.mockResolvedValue(null);

    const res = await trackExternalEventAsMeeting(input);

    expect(p.meetingAttendance!.createMany).not.toHaveBeenCalled();
    expect(res).toEqual({ ok: true, meeting: { id: "m-existing" } });
  });

  it("refuses an event that is already tracked when the actor isn't on it and it isn't lab-wide", async () => {
    const p = arrange({ general: false, event: { viewerInvited: false } });
    p.scheduledMeeting!.findMany.mockResolvedValue([{
      id: "m-existing",
      organizerId: "someone-else",
      participantUserIds: [],
    }]);

    expect(await trackExternalEventAsMeeting(input)).toEqual({
      ok: false,
      error: "This event is already tracked in DALI",
      status: 409,
    });
    expect(p.scheduledMeeting!.update).not.toHaveBeenCalled();
  });

  it("refuses a calendar link that isn't the actor's", async () => {
    const p = arrange();
    p.userCalendarLink!.findUnique.mockResolvedValue({
      id: "link-1",
      userId: "someone-else",
      externalEmail: "x@dali.dartmouth.edu",
    });

    expect(await trackExternalEventAsMeeting(input)).toMatchObject({ ok: false, status: 404 });
  });

  describe("an event on the actor's own calendar that matches someone else's meeting", () => {
    const REFUSED = { ok: false, error: "This event is already tracked in DALI", status: 409 };
    const victim = (over: Record<string, unknown> = {}) => ({
      id: "m-victim",
      organizerId: "someone-else",
      participantUserIds: [] as string[],
      guestEmails: [] as string[],
      googleOrganizerEmail: "boss@example.edu",
      externalEventId: "gcal-evt-1",
      iCalUID: "gcal-evt-1@google.com",
      organizerCalendarLinkId: "link-boss",
      organizerCalendarId: "primary",
      ...over,
    });
    const own = { ...input, calendarId: "primary" };
    function arrangeOwn(event: Partial<typeof GOOGLE_EVENT>, row = victim()) {
      const p = arrange({
        core: false,
        general: false,
        event: { recurrence: [], viewerInvited: true, organizerEmail: "boss@example.edu", ...event },
      });
      p.userCalendarLink!.findUnique.mockImplementation(async (a: { where: { id: string } }) =>
        a.where.id === "link-1"
          ? { id: "link-1", userId: "core-1", externalEmail: "me@gmail.com", user: { daliEmail: "me@dali.dartmouth.edu", dartmouthEmail: null } }
          : { userId: "someone-else", enabled: true },
      );
      p.scheduledMeeting!.findMany.mockResolvedValue([row]);
      p.scheduledMeeting!.update.mockResolvedValue({ ...row, participantUserIds: ["core-1"], selectedAt: null, createdAt: new Date() });
      return p;
    }
    const storedCopy = (attendeeEmails: string[]) =>
      vi.mocked(getGoogleEvent).mockImplementation(async (o) =>
        o.linkId === "link-boss"
          ? { ...GOOGLE_EVENT, recurrence: [], organizerEmail: "boss@example.edu", attendeeEmails }
          : { ...GOOGLE_EVENT, recurrence: [], viewerInvited: true, organizerEmail: "boss@example.edu" },
      );
    const untouched = (p: ReturnType<typeof arrangeOwn>) => {
      expect(p.scheduledMeeting!.update).not.toHaveBeenCalled();
      expect(p.scheduledMeeting!.create).not.toHaveBeenCalled();
      expect(syncMeetingShares).not.toHaveBeenCalled();
    };

    it("refuses a copy the actor organizes themselves when the meeting's stored organizer is someone else", async () => {
      const p = arrangeOwn({ organizerEmail: "me@gmail.com" });

      expect(await trackExternalEventAsMeeting(own)).toEqual(REFUSED);
      untouched(p);
      expect(getGoogleEvent).toHaveBeenCalledTimes(1);
    });

    it("refuses a copy that names the stored organizer when the meeting's own calendar does not list the actor", async () => {
      const p = arrangeOwn({});
      storedCopy(["ally@dali.dartmouth.edu"]);

      expect(await trackExternalEventAsMeeting(own)).toEqual(REFUSED);
      untouched(p);
      expect(getGoogleEvent).toHaveBeenLastCalledWith({ linkId: "link-boss", calendarId: "primary", eventId: "gcal-evt-1" });
    });

    it("refuses when the meeting's own calendar cannot be read", async () => {
      const p = arrangeOwn({});
      vi.mocked(getGoogleEvent).mockImplementation(async (o) => {
        if (o.linkId === "link-boss") throw new Error("revoked");
        return { ...GOOGLE_EVENT, recurrence: [], viewerInvited: true, organizerEmail: "boss@example.edu" };
      });

      expect(await trackExternalEventAsMeeting(own)).toEqual(REFUSED);
      untouched(p);
    });

    it("refuses when the meeting is linked through the actor's own calendar link", async () => {
      const p = arrangeOwn({}, victim({ organizerCalendarLinkId: "link-1" }));
      p.userCalendarLink!.findUnique.mockResolvedValue({
        id: "link-1",
        userId: "core-1",
        enabled: true,
        externalEmail: "me@gmail.com",
        user: { daliEmail: null, dartmouthEmail: null },
      });

      expect(await trackExternalEventAsMeeting(own)).toEqual(REFUSED);
      untouched(p);
      expect(getGoogleEvent).toHaveBeenCalledTimes(1);
    });

    it("does not let a general-calendar event open a meeting that lives on another calendar", async () => {
      const p = arrangeOwn({ organizerEmail: "boss@example.edu" });
      vi.mocked(isGeneralCalendarEvent).mockImplementation((id) => id === "dali@dartmouth.edu");
      storedCopy([]);

      expect(await trackExternalEventAsMeeting(input)).toEqual(REFUSED);
      untouched(p);
    });

    it("joins the actor when the meeting's own calendar lists one of their addresses", async () => {
      const p = arrangeOwn({});
      storedCopy(["Me@dali.dartmouth.edu"]);

      expect(await trackExternalEventAsMeeting(own)).toEqual({ ok: true, meeting: { id: "m-victim" } });
      expect(p.scheduledMeeting!.update).toHaveBeenCalledWith({
        where: { id: "m-victim" },
        data: { participantUserIds: { push: "core-1" } },
      });
    });

    it("joins the actor when their linked address is on the stored guest list", async () => {
      const p = arrangeOwn({}, victim({ guestEmails: ["Me@gmail.com"] }));

      expect(await trackExternalEventAsMeeting(own)).toMatchObject({ ok: true, meeting: { id: "m-victim" } });
      expect(p.scheduledMeeting!.update).toHaveBeenCalledTimes(1);
      expect(getGoogleEvent).toHaveBeenCalledTimes(1);
    });

    it("joins the Google organizer the roster missed, by their linked address", async () => {
      const p = arrangeOwn({ organizerEmail: "me@gmail.com" }, victim({ googleOrganizerEmail: "me@gmail.com" }));

      expect(await trackExternalEventAsMeeting(own)).toMatchObject({ ok: true, meeting: { id: "m-victim" } });
      expect(p.scheduledMeeting!.update).toHaveBeenCalledTimes(1);
    });

    it("does not re-open someone else's stopped meeting or point it at the actor's calendar", async () => {
      const p = arrangeOwn({ organizerEmail: "me@gmail.com" });
      p.scheduledMeeting!.findMany.mockResolvedValue([]);
      p.scheduledMeeting!.findFirst.mockResolvedValue(victim());

      expect(await trackExternalEventAsMeeting(own)).toEqual(REFUSED);
      untouched(p);
    });

    it("does not adopt a split into a series the actor has no claim on", async () => {
      const p = arrangeOwn({ iCalUID: "base_R20260928T130000@google.com" });
      vi.mocked(readEventForLink).mockImplementation(async (o) =>
        masterView(o.eventId ?? "x", {
          iCalUID: "base_R20260928T130000@google.com",
          organizerEmail: "me@gmail.com",
          start: new Date("2026-09-28T13:00:00.000Z"),
          end: new Date("2026-09-28T14:00:00.000Z"),
          recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"],
        }),
      );
      p.scheduledMeeting!.findMany.mockResolvedValue([
        victim({
          externalEventId: "base",
          iCalUID: "base@google.com",
          selectedAt: new Date("2026-09-14T13:00:00.000Z"),
          recurrenceRule: "FREQ=WEEKLY;BYDAY=MO",
        }),
      ]);

      const res = await trackExternalEventAsMeeting({
        ...own,
        eventId: "base_R20260928T130000_20261019T130000Z",
        recurringEventId: "base_R20260928T130000",
      });

      expect(res).toEqual(REFUSED);
      expect(createContinuationRow).not.toHaveBeenCalled();
      untouched(p);
    });
  });
});

describe("createScheduledMeeting — filing the first note through a notebook choice", () => {
  const mockPage = prisma as unknown as {
    scheduledMeeting: { create: ReturnType<typeof vi.fn> };
    meetingAttendance: { createMany: ReturnType<typeof vi.fn> };
    page: { findUnique: ReturnType<typeof vi.fn> };
  };
  const base = {
    organizerId: "org-1",
    organizerEmail: "org@dali.dartmouth.edu",
    title: "Weekly check-in",
    durationMinutes: 60,
    scope: { type: "None" } as const,
    startTime: "2026-09-10T15:00:00.000Z",
    createNote: true,
  };
  const recorded = () => mockPage.scheduledMeeting.create.mock.calls[0]![0].data;

  beforeEach(() => {
    mockPage.scheduledMeeting.create.mockResolvedValue({ id: "m1", ownerCalendarEmail: base.organizerEmail });
    mockPage.meetingAttendance.createMany.mockResolvedValue({});
    vi.mocked(loadShareableNotebook).mockResolvedValue({ id: "nb-9", title: "Weekly", templatePageId: null } as never);
    vi.mocked(createNotebook).mockResolvedValue({ id: "nb-new" });
  });

  it("files into an existing notebook, makes it the series default, and skips the type-keyed notebook", async () => {
    const res = await createScheduledMeeting({ ...base, notebook: { existingId: "nb-9" } });

    expect(res).toMatchObject({ ok: true, notePageId: "page-tab", notebookId: "nb-9", createdNotebook: false });
    expect(loadShareableNotebook).toHaveBeenCalledWith("nb-9", "org-1");
    expect(recorded()).toMatchObject({ notebookId: "nb-9", meetingType: "Other", meetingTypeLabel: "Weekly", projectId: null });
    expect(syncMeetingShares).toHaveBeenCalledWith("m1", undefined);
    expect(createNotebookTab).toHaveBeenCalledWith(expect.objectContaining({ notebookId: "nb-9", meetingNoteId: "m1" }));
    expect(ensureMeetingNotebook).not.toHaveBeenCalled();
    expect(createNotebook).not.toHaveBeenCalled();
  });

  it("records a project meeting as Team with the project", async () => {
    await createScheduledMeeting({ ...base, projectId: "proj-7", notebook: { existingId: "nb-9" } });

    expect(recorded()).toMatchObject({ meetingType: "Team", meetingTypeLabel: null, projectId: "proj-7", notebookId: "nb-9" });
  });

  it("creates a new notebook at the space's folder with its template and reports it as created", async () => {
    mockPage.page.findUnique.mockResolvedValue({ id: "tpl-1", isTemplate: true, archivedAt: null });

    const res = await createScheduledMeeting({
      ...base,
      notebook: { title: "Standup", templatePageId: "tpl-1" },
    });

    expect(createNotebook).toHaveBeenCalledWith({
      title: "Standup",
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: "folder-lab-notes",
      templatePageId: "tpl-1",
      actorId: "org-1",
    });
    expect(res).toMatchObject({ ok: true, notebookId: "nb-new", createdNotebook: true });
    expect(recorded()).toMatchObject({ notebookId: "nb-new", meetingType: "Other", meetingTypeLabel: "Standup" });
    expect(copyPageBody).toHaveBeenCalledWith("tpl-1", "page-tab");
  });

  it("puts a new notebook in the lab's Meeting assets folder", async () => {
    await createScheduledMeeting({ ...base, notebook: { title: "Standup" } });

    expect(createNotebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Lab", parentPageId: "folder-lab-notes" }));
  });

  describe("with simple filing on", () => {
    beforeEach(() => {
      vi.mocked(simpleFilingEnabled).mockResolvedValue(true);
      vi.mocked(ensureLabMeetingsReceiver).mockResolvedValue("lab-meetings");
    });

    it("creates a General notebook in Meetings that only the invitees can open", async () => {
      await createScheduledMeeting({ ...base, notebook: { title: "Standup" } });

      expect(createNotebook).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceType: "Lab", parentPageId: "lab-meetings", restricted: true }),
      );
    });

    it("leaves a General notebook open to the lab when the organizer chose that", async () => {
      await createScheduledMeeting({ ...base, notebook: { title: "Standup", audience: "lab" } });

      expect(createNotebook).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceType: "Lab", parentPageId: "lab-meetings" }),
      );
      expect(vi.mocked(createNotebook).mock.calls[0]![0]).not.toHaveProperty("restricted");
    });

    it("restricts a General whiteboard", async () => {
      await createScheduledMeeting({ ...base, createNote: false, createWhiteboard: true, projectId: null, meetingType: "Other", meetingTypeLabel: "Sync" });

      expect(createLabMeetingPage).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "Whiteboard", parentPageId: "lab-meetings", restricted: true }),
      );
    });

    it("ignores the audience for a project notebook", async () => {
      await createScheduledMeeting({ ...base, projectId: "proj-7", notebook: { title: "Team sync", audience: "invitees" } });

      expect(vi.mocked(createNotebook).mock.calls[0]![0]).not.toHaveProperty("restricted");
      expect(ensureLabMeetingsReceiver).not.toHaveBeenCalled();
    });
  });

  it("ignores an audience while simple filing is off", async () => {
    await createScheduledMeeting({ ...base, notebook: { title: "Standup", audience: "invitees" } });

    expect(vi.mocked(createNotebook).mock.calls[0]![0]).not.toHaveProperty("restricted");
    expect(ensureLabMeetingsReceiver).not.toHaveBeenCalled();
  });

  it("puts a Core meeting's new notebook in Core's folder by default", async () => {
    await createScheduledMeeting({ ...base, isCoreMeeting: true, notebook: { title: "Core sync" } });

    expect(createNotebook).toHaveBeenCalledWith(expect.objectContaining({ workspaceType: "Core", parentPageId: "folder-core" }));
  });

  it("puts a project meeting's new notebook in the project", async () => {
    await createScheduledMeeting({ ...base, projectId: "proj-7", notebook: { title: "Team sync" } });

    expect(createNotebook).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceType: "Project", workspaceId: "proj-7", parentPageId: "folder-project" }),
    );
  });

  it("never moves or links an existing notebook", async () => {
    await createScheduledMeeting({ ...base, notebook: { existingId: "nb-9" } });

    expect(moveItem).not.toHaveBeenCalled();
  });

  it("answers without declined links or moves", async () => {
    const res = await createScheduledMeeting({ ...base, notebook: { title: "Standup" } });

    expect(res).not.toHaveProperty("declinedLinks");
    expect(res).not.toHaveProperty("declinedMove");
  });

  it("refuses without creating the meeting when the notebook can't be used", async () => {
    vi.mocked(loadShareableNotebook).mockRejectedValue(new NotebookError("You can't share this notebook", 403));

    const res = await createScheduledMeeting({ ...base, notebook: { existingId: "nb-9" } });

    expect(res).toEqual({ ok: false, error: "You can't share this notebook" });
    expect(mockPage.scheduledMeeting.create).not.toHaveBeenCalled();
  });

  it("still derives a type for a whiteboard-only meeting that names no notebook", async () => {
    const res = await createScheduledMeeting({ ...base, createNote: false, createWhiteboard: true, projectId: "proj-7" });

    expect(res).toMatchObject({ ok: true, notePageId: null });
    expect(recorded()).toMatchObject({ meetingType: "Team", projectId: "proj-7", notebookId: null });
  });
});
