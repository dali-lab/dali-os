import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: {
    scheduledMeeting: { findUnique: vi.fn(), update: vi.fn() },
    googleReconcileLog: { findMany: vi.fn() },
    userCalendarLink: { count: vi.fn() },
  },
  flag: vi.fn(),
  record: vi.fn(),
  changed: vi.fn(),
  googleWrite: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ googleReconcileEnabled: h.flag }));
vi.mock("~/calendar/lib/meeting-events.server", () => ({ recordMeetingCancelled: h.record }));
vi.mock("~/calendar/lib/external-cache.server", () => ({ markCalendarChanged: h.changed }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  deleteGoogleCalendarEvent: h.googleWrite,
  patchGoogleCalendarEvent: h.googleWrite,
}));
vi.mock("~/lib/notify.server", () => ({ notify: h.notify }));
vi.mock("~/lib/events/emit.server", () => ({
  memberActor: (id: string) => ({ kind: "member", id }),
  withEvents: async (fn: (tx: unknown) => unknown) => fn(h.prisma),
}));

import {
  cancelMaybeDeletedMeeting,
  keepMaybeDeletedMeeting,
  loadGoogleSyncState,
} from "~/calendar/lib/google-sync-state.server";

const NOW = new Date("2026-10-14T16:00:00Z");
const GENERAL = "general@example.edu";

const row = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  selectedAt: new Date("2026-09-14T19:00:00Z"),
  recurrenceRule: "FREQ=WEEKLY;BYDAY=MO",
  durationMinutes: 60,
  exceptions: [],
  organizerId: "org",
  status: "Confirmed",
  externalEventId: "evt1",
  organizerCalendarId: null,
  continuesFromId: null,
  googleReadFailures: 0,
  googleReadError: null,
  googleMaybeDeletedAt: null,
  googleMaybeDeletedDismissedAt: null,
  continuesFrom: null,
  continuations: [],
  ...over,
});

const state = (viewerId = "org", isCore = false) => loadGoogleSyncState({ meetingId: "m1", viewerId, isCore, now: NOW });

beforeEach(() => {
  vi.clearAllMocks();
  h.flag.mockResolvedValue(true);
  h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());
  h.prisma.googleReconcileLog.findMany.mockResolvedValue([]);
  h.prisma.userCalendarLink.count.mockResolvedValue(0);
  process.env.DALI_GENERAL_CALENDAR_ID = GENERAL;
});

describe("loadGoogleSyncState", () => {
  it("returns nothing with the flag off, without reading the meeting", async () => {
    h.flag.mockResolvedValue(false);
    expect(await state()).toBeNull();
    expect(h.prisma.scheduledMeeting.findUnique).not.toHaveBeenCalled();
  });

  it("is quiet for a meeting with nothing to say", async () => {
    expect(await state()).toEqual({ updated: null, continuation: null, unreachable: null, maybeDeleted: null });
  });

  it("reports the latest applied write from the log", async () => {
    h.prisma.googleReconcileLog.findMany.mockResolvedValue([
      { kind: "fields", runId: "r1", after: { title: "New" }, createdAt: new Date("2026-10-14T14:00:00Z") },
    ]);
    const out = await state("someone-else");
    expect(out?.updated).toEqual({ what: "Title", atIso: "2026-10-14T14:00:00.000Z" });
    expect(h.prisma.googleReconcileLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ scheduledMeetingId: "m1" }) }),
    );
  });

  it("does not read the log for a meeting with no Google event", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row({ externalEventId: null }));
    expect((await state())?.updated).toBeNull();
    expect(h.prisma.googleReconcileLog.findMany).not.toHaveBeenCalled();
  });

  it("links a parent forward to its live continuation", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(
      row({
        recurrenceRule: "FREQ=WEEKLY;BYDAY=MO;UNTIL=20270111T200000Z",
        continuations: [
          { id: "c1", selectedAt: new Date("2027-01-12T15:30:00Z"), recurrenceRule: "FREQ=WEEKLY;BYDAY=TU", durationMinutes: 60, exceptions: [] },
        ],
      }),
    );
    expect((await state())?.continuation).toEqual({ id: "c1", linkLabel: "Open series", text: "Moved to Tuesdays at 10:30 AM from Jan 12." });
    const where = h.prisma.scheduledMeeting.findUnique.mock.calls[0]![0].select.continuations.where;
    expect(where).toEqual({ status: { not: "Cancelled" } });
  });

  it("links a continuation back to its parent", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(
      row({
        selectedAt: new Date("2027-01-12T15:30:00Z"),
        recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
        continuesFromId: "p1",
        continuesFrom: {
          id: "p1",
          selectedAt: new Date("2026-09-14T19:00:00Z"),
          recurrenceRule: "FREQ=WEEKLY;BYDAY=MO;UNTIL=20270111T200000Z",
          durationMinutes: 60,
          exceptions: [],
        },
      }),
    );
    expect((await state())?.continuation).toEqual({
      id: "p1",
      linkLabel: "Earlier weeks",
      text: "Until Jan 11 this met on Mondays at 3:00 PM.",
    });
  });

  describe("can't reach Google", () => {
    const failing = (over: Record<string, unknown> = {}) =>
      h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row({ googleReadFailures: 3, ...over }));

    it("stays quiet before three failures", async () => {
      failing({ googleReadFailures: 2 });
      expect((await state())?.unreachable).toBeNull();
    });

    it("offers a reconnect to the organizer whose own link was revoked", async () => {
      failing({ googleReadError: "link_revoked:l1|Google token refresh failed (400)" });
      h.prisma.userCalendarLink.count.mockResolvedValue(1);
      expect((await state("org"))?.unreachable?.kind).toBe("reconnect");
      expect(h.prisma.userCalendarLink.count).toHaveBeenCalledWith({ where: { id: { in: ["l1"] }, userId: "org" } });
    });

    it("explains a move when the revoked link is someone else's", async () => {
      failing({ googleReadError: "link_revoked:l1|x" });
      expect((await state("org"))?.unreachable?.kind).toBe("other");
    });

    it("explains a move for any other failure", async () => {
      failing({ googleReadError: "Google returned more events than one read covers" });
      expect((await state("org"))?.unreachable?.kind).toBe("other");
      expect(h.prisma.userCalendarLink.count).not.toHaveBeenCalled();
    });

    it("shows Core the notice on General Calendar events only", async () => {
      failing({ organizerCalendarId: GENERAL });
      expect((await state("core", true))?.unreachable?.kind).toBe("other");
      failing({ organizerCalendarId: null });
      expect((await state("core", true))?.unreachable).toBeNull();
    });

    it("shows other members nothing", async () => {
      failing({ organizerCalendarId: GENERAL, googleReadError: "link_revoked:l1|x" });
      expect((await state("member", false))?.unreachable).toBeNull();
    });

    it("shows nothing on a cancelled meeting", async () => {
      failing({ status: "Cancelled" });
      expect((await state("org"))?.unreachable).toBeNull();
    });
  });

  describe("maybe deleted", () => {
    const flagged = (over: Record<string, unknown> = {}) =>
      h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row({ googleMaybeDeletedAt: new Date("2026-10-14T10:00:00Z"), ...over }));

    it("shows the organizer a flagged meeting", async () => {
      flagged();
      expect((await state("org"))?.maybeDeleted?.text).toBe(
        "This meeting may have been deleted in Google Calendar. DALI OS left it as it is.",
      );
    });

    it("hides it from Core and members", async () => {
      flagged({ organizerCalendarId: GENERAL });
      expect((await state("core", true))?.maybeDeleted).toBeNull();
      expect((await state("member"))?.maybeDeleted).toBeNull();
    });

    it("hides it after a dismissal and shows it again when flagged anew", async () => {
      flagged({ googleMaybeDeletedDismissedAt: new Date("2026-10-14T12:00:00Z") });
      expect((await state("org"))?.maybeDeleted).toBeNull();
      flagged({ googleMaybeDeletedAt: new Date("2026-10-14T15:00:00Z"), googleMaybeDeletedDismissedAt: new Date("2026-10-14T12:00:00Z") });
      expect((await state("org"))?.maybeDeleted).not.toBeNull();
    });
  });
});

describe("maybe-deleted actions", () => {
  const flagged = (over: Record<string, unknown> = {}) =>
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue({
      organizerId: "org",
      participantUserIds: ["u2"],
      status: "Confirmed",
      googleMaybeDeletedAt: new Date("2026-10-14T10:00:00Z"),
      googleMaybeDeletedDismissedAt: null,
      ...over,
    });

  it("keeps the meeting by recording a dismissal, and nothing else", async () => {
    flagged();
    expect(await keepMaybeDeletedMeeting("m1", "org", NOW)).toEqual({ ok: true });
    expect(h.prisma.scheduledMeeting.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { googleMaybeDeletedDismissedAt: NOW } });
    expect(h.record).not.toHaveBeenCalled();
  });

  it("cancels in DALI OS the way stopping tracking does: no emails, no Google writes", async () => {
    flagged();
    expect(await cancelMaybeDeletedMeeting("m1", "org")).toEqual({ ok: true });
    expect(h.prisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { status: "Cancelled", cancelReason: "CancelledInDali", googleMaybeDeletedAt: null },
    });
    expect(h.record).toHaveBeenCalledWith(h.prisma, { meetingId: "m1", actor: { kind: "member", id: "org" }, scope: "all" });
    expect(h.changed).toHaveBeenCalledWith("org", ["org", "u2"]);
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.googleWrite).not.toHaveBeenCalled();
  });

  it.each([
    ["keep", keepMaybeDeletedMeeting],
    ["cancel", cancelMaybeDeletedMeeting],
  ])("refuses %s from anyone but the organizer", async (_name, run) => {
    flagged();
    expect(await run("m1", "core")).toEqual({ ok: false, error: "Forbidden", status: 403 });
    expect(h.prisma.scheduledMeeting.update).not.toHaveBeenCalled();
  });

  it.each([
    ["keep", keepMaybeDeletedMeeting],
    ["cancel", cancelMaybeDeletedMeeting],
  ])("refuses %s when there is nothing flagged or it was dismissed", async (_name, run) => {
    flagged({ googleMaybeDeletedAt: null });
    expect(await run("m1", "org")).toMatchObject({ ok: false, status: 409 });
    flagged({ googleMaybeDeletedDismissedAt: new Date("2026-10-14T12:00:00Z") });
    expect(await run("m1", "org")).toMatchObject({ ok: false, status: 409 });
    flagged({ status: "Cancelled" });
    expect(await run("m1", "org")).toMatchObject({ ok: false, status: 409 });
    expect(h.prisma.scheduledMeeting.update).not.toHaveBeenCalled();
  });

  it.each([
    ["keep", keepMaybeDeletedMeeting],
    ["cancel", cancelMaybeDeletedMeeting],
  ])("refuses %s with the flag off or a missing meeting", async (_name, run) => {
    flagged();
    h.flag.mockResolvedValue(false);
    expect(await run("m1", "org")).toMatchObject({ ok: false, status: 404 });
    h.flag.mockResolvedValue(true);
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(null);
    expect(await run("m1", "org")).toMatchObject({ ok: false, status: 404 });
  });
});
