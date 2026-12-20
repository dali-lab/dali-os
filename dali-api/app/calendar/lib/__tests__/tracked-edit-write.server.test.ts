import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    meetingException: { findUnique: vi.fn() },
    scheduledMeeting: { update: vi.fn(), findFirst: vi.fn() },
  },
}));
const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  scheduledMeeting: { findFirst: vi.fn(), findUnique: vi.fn() },
}));
vi.mock("~/lib/events/emit.server", () => ({
  withEvents: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  memberActor: (id: string) => ({ kind: "member", userId: id }),
}));
vi.mock("~/calendar/lib/google-reconcile-apply.server", () => ({
  createContinuationRow: vi.fn(),
  meetingSelect: { id: true },
}));
vi.mock("~/calendar/lib/meeting-shares.server", () => ({ syncMeetingShares: vi.fn() }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  createGoogleCalendarEvent: vi.fn(),
  patchGoogleCalendarEvent: vi.fn(),
  deleteGoogleCalendarEvent: vi.fn(),
}));
vi.mock("~/calendar/lib/google-event-reads.server", () => ({
  readEventForLink: vi.fn(),
  CONTINUES_FROM_KEY: "daliContinuesFrom",
  CONTINUATION_CUT_KEY: "daliCut",
}));
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ reconcileMeeting: vi.fn() }));
vi.mock("~/calendar/lib/meeting-invites.server", () => ({ googleAttendeesFor: vi.fn() }));
vi.mock("~/calendar/lib/tracked-edit.server", () => ({
  trackedEditAccess: vi.fn(),
  trackedBlockedMessage: vi.fn(async () => "BLOCKED"),
}));

import { prisma } from "~/lib/db.server";
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  patchGoogleCalendarEvent,
} from "~/calendar/lib/google-calendar.server";
import { readEventForLink, type GoogleEventView } from "~/calendar/lib/google-event-reads.server";
import { reconcileMeeting } from "~/calendar/lib/google-reconcile.server";
import { createContinuationRow } from "~/calendar/lib/google-reconcile-apply.server";
import { syncMeetingShares } from "~/calendar/lib/meeting-shares.server";
import { googleAttendeesFor } from "~/calendar/lib/meeting-invites.server";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import {
  CONTINUATION_NEEDS_ORGANIZER,
  cancelTrackedMeeting,
  updateTrackedMeeting,
  type TrackedUpdateMeeting,
} from "~/calendar/lib/tracked-edit-write.server";

const db = prisma as unknown as {
  meetingException: { findUnique: ReturnType<typeof vi.fn> };
  scheduledMeeting: { update: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn> };
};
const patch = vi.mocked(patchGoogleCalendarEvent);
const create = vi.mocked(createGoogleCalendarEvent);
const del = vi.mocked(deleteGoogleCalendarEvent);
const reconcile = vi.mocked(reconcileMeeting);
const makeRow = vi.mocked(createContinuationRow);

const SELECTED = new Date("2026-09-10T15:00:00.000Z");
const CUT = "2026-09-17T15:00:00.000Z";

const meeting = (over: Partial<TrackedUpdateMeeting> = {}): TrackedUpdateMeeting => ({
  id: "m1",
  organizerId: "u-org",
  title: "Sync",
  participantUserIds: ["u-org", "u2"],
  selectedAt: SELECTED,
  createdAt: new Date("2026-08-01T00:00:00.000Z"),
  durationMinutes: 60,
  externalEventId: "evt1",
  iCalUID: "evt1@google.com",
  organizerCalendarId: null,
  googleOrganizerEmail: "ada@example.edu",
  recurrenceRule: "FREQ=WEEKLY;BYDAY=TH",
  location: null,
  description: null,
  ...over,
});

const event = (over: Partial<GoogleEventView> = {}): GoogleEventView => ({
  id: "evt1-master",
  iCalUID: "evt1@google.com",
  etag: null,
  status: "confirmed",
  updated: null,
  summary: "Sync",
  location: null,
  description: null,
  recurrence: [],
  recurringEventId: null,
  start: SELECTED,
  end: new Date("2026-09-10T16:00:00.000Z"),
  allDay: false,
  timeZone: "America/New_York",
  originalStart: null,
  organizerEmail: "ada@example.edu",
  organizerSelf: true,
  creatorEmail: null,
  guestsCanModify: false,
  continuation: null,
  attendeeEmails: ["u2@example.edu", "outside@example.edu"],
  optionalAttendeeEmails: [],
  ...over,
});

const input = (over: Record<string, unknown> = {}) => ({
  title: "Sync",
  durationMinutes: 60,
  scope: { type: "UserList" as const, participantUserIds: ["u2"] },
  startTime: SELECTED.toISOString(),
  ...over,
});

const run = (over: Record<string, unknown> = {}, m = meeting()) =>
  updateTrackedMeeting({
    meeting: m,
    actorUserId: "viewer",
    input: input(over),
    editScope: "all",
    participantUserIds: ["u-org", "u2"],
    guestEmails: [],
    optionalUserIds: [],
    ...(over.run as object | undefined),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(trackedEditAccess).mockResolvedValue({ editable: true, linkId: "mine", calendarId: "primary", stored: false });
  vi.mocked(readEventForLink).mockResolvedValue(event());
  vi.mocked(googleAttendeesFor).mockResolvedValue([]);
  db.meetingException.findUnique.mockResolvedValue(null);
  db.scheduledMeeting.update.mockResolvedValue({});
  reconcile.mockResolvedValue({ status: "applied", changes: 0 });
  patch.mockResolvedValue(undefined);
  del.mockResolvedValue(undefined);
  create.mockResolvedValue({ eventId: "evt-new", iCalUID: "evt-new@google.com", htmlLink: null, meetUrl: null });
  tx.scheduledMeeting.findFirst.mockResolvedValue(null);
  tx.scheduledMeeting.findUnique.mockResolvedValue({ id: "m1" });
  db.scheduledMeeting.findFirst.mockResolvedValue(null);
  makeRow.mockResolvedValue({ id: "m-new", holdMove: null });
});

describe("updateTrackedMeeting", () => {
  describe("access", () => {
    it("returns the blocked copy as a 409 and touches nothing when the viewer can't edit in Google", async () => {
      vi.mocked(trackedEditAccess).mockResolvedValue({ editable: false, message: "BLOCKED" });

      const res = await run({ title: "New" });

      expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
      expect(readEventForLink).not.toHaveBeenCalled();
      expect(patch).not.toHaveBeenCalled();
      expect(db.scheduledMeeting.update).not.toHaveBeenCalled();
      expect(reconcile).not.toHaveBeenCalled();
    });

    it("writes through the viewer's own link and calendar, not the stored organizer link", async () => {
      await run({ title: "New" });

      expect(patch).toHaveBeenCalledWith(expect.objectContaining({ linkId: "mine", calendarId: "primary", eventId: "evt1-master" }));
    });

    it("reads the viewer's copy by iCalUID when their link isn't the stored one, by event id when it is", async () => {
      await run({ title: "New" });
      expect(readEventForLink).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: null, iCalUID: "evt1@google.com" }));

      vi.mocked(trackedEditAccess).mockResolvedValue({ editable: true, linkId: "tracker", calendarId: "cal", stored: true });
      await run({ title: "New" });
      expect(readEventForLink).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: "evt1" }));
    });
  });

  describe("Google refusal", () => {
    it.each([403, 404, 410])("turns a %s into a 409 with the blocked copy and changes nothing in DALI", async (status) => {
      patch.mockRejectedValue(new Error(`Google events.patch failed (${status}): nope`));

      const res = await run({ title: "New", location: "Rm 2", roomIds: ["r1"] });

      expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
      expect(db.scheduledMeeting.update).not.toHaveBeenCalled();
      expect(reconcile).not.toHaveBeenCalled();
    });

    it("reports a Google outage as a retryable 502, not a refusal", async () => {
      patch.mockRejectedValue(new Error("Google events.patch failed (503): down"));

      const res = await run({ title: "New" });

      expect(res).toEqual({ ok: false, error: "Couldn't save to Google Calendar. Try again.", status: 502 });
      expect(reconcile).not.toHaveBeenCalled();
    });

    it("treats an unreadable event as a refusal", async () => {
      vi.mocked(readEventForLink).mockRejectedValue(new Error("Google read failed (404)"));

      const res = await run({ title: "New" });

      expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
      expect(patch).not.toHaveBeenCalled();
    });
  });

  describe("scope all", () => {
    it("patches only what changed and then reconciles so DALI takes Google's result", async () => {
      expect(await run({ title: "Renamed" })).toEqual({ ok: true });

      const body = patch.mock.calls[0]![0];
      expect(body).toMatchObject({ summary: "Renamed", sendUpdates: "all" });
      expect(body).not.toHaveProperty("startIso");
      expect(body).not.toHaveProperty("recurrenceRule");
      expect(body).not.toHaveProperty("attendees");
      expect(reconcile).toHaveBeenCalledWith("m1");
      expect(patch.mock.invocationCallOrder[0]).toBeLessThan(reconcile.mock.invocationCallOrder[0]!);
    });

    it("sends no summary when the title is unchanged", async () => {
      await run({ location: "Rm 2" });

      expect(patch.mock.calls[0]![0]).not.toHaveProperty("summary");
    });

    it("never hand-applies the title or time in DALI", async () => {
      await run({ title: "Renamed", startTime: "2026-09-10T17:00:00.000Z" });

      expect(db.scheduledMeeting.update).toHaveBeenCalledTimes(1);
      const data = db.scheduledMeeting.update.mock.calls[0]![0].data;
      expect(data).not.toHaveProperty("title");
      expect(data).not.toHaveProperty("selectedAt");
    });

    it("moves the series start by the same shift the shown occurrence moved", async () => {
      db.meetingException.findUnique.mockResolvedValue({ overrideStart: new Date("2026-09-17T16:00:00.000Z") });

      await run({ startTime: "2026-09-17T17:00:00.000Z", occurrenceStart: "2026-09-17T15:00:00.000Z" });

      expect(patch.mock.calls[0]![0]).toMatchObject({
        startIso: "2026-09-10T16:00:00.000Z",
        endIso: "2026-09-10T17:00:00.000Z",
        timeZone: "America/New_York",
      });
    });

    it("patches the time when only the duration changed", async () => {
      await run({ durationMinutes: 90 });

      expect(patch.mock.calls[0]![0]).toMatchObject({
        startIso: SELECTED.toISOString(),
        endIso: "2026-09-10T16:30:00.000Z",
      });
    });

    it("patches the rule only when it differs from the stored one", async () => {
      await run({ recurrenceRule: "FREQ=WEEKLY;BYDAY=TH" });
      expect(patch.mock.calls[0]![0]).not.toHaveProperty("recurrenceRule");

      await run({ recurrenceRule: "FREQ=WEEKLY;BYDAY=FR" });
      expect(patch.mock.calls[1]![0]).toMatchObject({ recurrenceRule: "FREQ=WEEKLY;BYDAY=FR" });
    });

    it("saves location, description and rooms in DALI once Google accepted", async () => {
      await run({ location: " Rm 2 ", description: "Agenda", roomIds: ["r1", "r2"] });

      expect(patch.mock.calls[0]![0]).toMatchObject({ location: "Rm 2", description: "Agenda" });
      expect(db.scheduledMeeting.update).toHaveBeenCalledWith({
        where: { id: "m1" },
        data: { location: "Rm 2", description: "Agenda", rooms: { set: [{ id: "r1" }, { id: "r2" }] } },
      });
    });

    it("clears a location and description Google still holds, and leaves them out once they match", async () => {
      vi.mocked(readEventForLink).mockResolvedValue(event({ location: "Rm 1", description: "Old" }));
      await run({ location: "", description: "" });
      expect(patch.mock.calls[0]![0]).toMatchObject({ location: "", description: "" });

      patch.mockClear();
      vi.mocked(readEventForLink).mockResolvedValue(event({ location: "Rm 2", description: "Agenda" }));
      await run({ location: "Rm 2", description: "Agenda" });
      expect(patch.mock.calls[0]![0]).not.toHaveProperty("location");
      expect(patch.mock.calls[0]![0]).not.toHaveProperty("description");

      patch.mockClear();
      vi.mocked(readEventForLink).mockResolvedValue(event());
      await run({ location: "", description: "" });
      expect(patch.mock.calls[0]![0]).not.toHaveProperty("location");
    });

    it("clears location and description to null when emptied", async () => {
      await run({ location: "", description: "" });

      expect(db.scheduledMeeting.update.mock.calls[0]![0].data).toEqual({ location: null, description: null });
    });

    it("leaves rooms alone when the edit sends none", async () => {
      await run({ location: "Rm 2" });

      expect(db.scheduledMeeting.update.mock.calls[0]![0].data).not.toHaveProperty("rooms");
    });

    it("adds a new guest to Google's list and keeps the guests DALI doesn't know", async () => {
      vi.mocked(googleAttendeesFor).mockResolvedValueOnce([
        { email: "u2@example.edu", displayName: "U Two" },
        { email: "u3@example.edu", displayName: "U Three" },
      ]);

      await updateTrackedMeeting({
        meeting: meeting(),
        actorUserId: "viewer",
        input: input(),
        editScope: "all",
        participantUserIds: ["u-org", "u2", "u3"],
        guestEmails: [],
        optionalUserIds: [],
      });

      expect(patch.mock.calls.at(-1)![0].attendees).toEqual([
        { email: "u2@example.edu" },
        { email: "outside@example.edu" },
        { email: "u3@example.edu", displayName: "U Three" },
      ]);
    });

    it("removes only the guest DALI dropped", async () => {
      vi.mocked(googleAttendeesFor).mockResolvedValueOnce([]).mockResolvedValueOnce([{ email: "u2@example.edu" }]);

      await updateTrackedMeeting({
        meeting: meeting(),
        actorUserId: "viewer",
        input: input(),
        editScope: "all",
        participantUserIds: ["u-org"],
        guestEmails: [],
        optionalUserIds: [],
      });

      expect(patch.mock.calls[0]![0].attendees).toEqual([{ email: "outside@example.edu" }]);
    });

    it("marks DALI's optional guests optional and keeps Google's flag on guests DALI doesn't know", async () => {
      vi.mocked(readEventForLink).mockResolvedValue(
        event({ optionalAttendeeEmails: ["outside@example.edu"] }),
      );
      vi.mocked(googleAttendeesFor).mockResolvedValueOnce([{ email: "u2@example.edu", optional: true }]);

      await run({ optionalUserIds: ["u2"], run: { optionalUserIds: ["u2"] } });

      expect(googleAttendeesFor).toHaveBeenCalledWith(["u-org", "u2"], [], ["u2"]);
      expect(patch.mock.calls[0]![0].attendees).toEqual([
        { email: "u2@example.edu", optional: true },
        { email: "outside@example.edu", optional: true },
      ]);
      expect(db.scheduledMeeting.update.mock.calls[0]![0].data).toMatchObject({ optionalUserIds: ["u2"] });
    });

    it("turns Optional off in Google when DALI does", async () => {
      vi.mocked(readEventForLink).mockResolvedValue(event({ optionalAttendeeEmails: ["u2@example.edu"] }));
      vi.mocked(googleAttendeesFor).mockResolvedValueOnce([{ email: "u2@example.edu" }]);

      await run({ optionalUserIds: [] });

      expect(patch.mock.calls[0]![0].attendees).toEqual([{ email: "u2@example.edu" }, { email: "outside@example.edu" }]);
    });

    it("writes no guest list when nothing about the guests changed", async () => {
      vi.mocked(googleAttendeesFor).mockResolvedValueOnce([{ email: "u2@example.edu" }]);
      await run({ title: "Renamed" });
      expect(patch.mock.calls[0]![0]).not.toHaveProperty("attendees");
    });

    it("never writes a guest list when Google hides it", async () => {
      vi.mocked(readEventForLink).mockResolvedValue(event({ attendeeEmails: null }));
      vi.mocked(googleAttendeesFor).mockResolvedValue([{ email: "new@example.edu" }]);

      await run({ title: "Renamed" });

      expect(patch.mock.calls[0]![0]).not.toHaveProperty("attendees");
    });

    it("never creates a Google event or sends a DALI invite", async () => {
      await run({ title: "Renamed" });

      expect(create).not.toHaveBeenCalled();
    });

    it("still succeeds when the reconcile afterwards fails", async () => {
      reconcile.mockRejectedValue(new Error("boom"));

      expect(await run({ title: "Renamed" })).toEqual({ ok: true });
    });
  });

  describe("scope this", () => {
    const runThis = (over: Record<string, unknown> = {}) =>
      updateTrackedMeeting({
        meeting: meeting(),
        actorUserId: "viewer",
        input: input({ occurrenceEventId: "evt1_20260917T150000Z", occurrenceStart: CUT, ...over }),
        editScope: "this",
        participantUserIds: ["u2"],
        guestEmails: [],
        optionalUserIds: [],
      });

    it("patches the instance, ignores rooms, and reconciles", async () => {
      expect(await runThis({ title: "One-off", startTime: "2026-09-17T17:00:00.000Z", roomIds: ["r1"] })).toEqual({ ok: true });

      expect(patch).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: "evt1_20260917T150000Z",
          summary: "One-off",
          startIso: "2026-09-17T17:00:00.000Z",
          endIso: "2026-09-17T18:00:00.000Z",
        }),
      );
      expect(db.scheduledMeeting.update).not.toHaveBeenCalled();
      expect(reconcile).toHaveBeenCalledWith("m1");
    });

    it("needs the instance id", async () => {
      const res = await runThis({ occurrenceEventId: undefined });

      expect(res).toEqual({ ok: false, error: "occurrenceEventId is required for scope=this", status: 400 });
      expect(patch).not.toHaveBeenCalled();
    });
  });

  describe("scope following", () => {
    const runFollowing = (over: Record<string, unknown> = {}, m = meeting()) =>
      updateTrackedMeeting({
        meeting: m,
        actorUserId: "viewer",
        input: input({ occurrenceStart: CUT, startTime: "2026-09-17T16:00:00.000Z", title: "Later", ...over }),
        editScope: "following",
        participantUserIds: ["u-org", "u2"],
        guestEmails: [],
        optionalUserIds: [],
      });

    it("cuts the old series in Google, inserts the new event marked with its parent, then records exactly one continuation", async () => {
      expect(await runFollowing()).toEqual({ ok: true });

      expect(patch).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: "evt1-master", recurrenceRule: expect.stringContaining("UNTIL=20260917T145959Z") }),
      );
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          linkId: "mine",
          calendarId: "primary",
          summary: "Later",
          startIso: "2026-09-17T16:00:00.000Z",
          endIso: "2026-09-17T17:00:00.000Z",
          recurrenceRule: expect.stringContaining("FREQ=WEEKLY"),
          attendees: [{ email: "u2@example.edu" }, { email: "outside@example.edu" }],
          privateProperties: { daliContinuesFrom: "evt1", daliCut: CUT },
        }),
      );
      expect(patch.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0]!);
      expect(create.mock.invocationCallOrder[0]).toBeLessThan(makeRow.mock.invocationCallOrder[0]!);
      expect(makeRow).toHaveBeenCalledTimes(1);
      expect(makeRow.mock.calls[0]![1]).toMatchObject({
        parentId: "m1",
        cut: new Date(CUT),
        shiftMs: 3_600_000,
        parentRule: expect.stringContaining("UNTIL=20260917T145959Z"),
        transferred: false,
        fold: false,
        actor: { kind: "member", userId: "viewer" },
        spec: {
          externalEventId: "evt-new",
          iCalUID: "evt-new@google.com",
          selectedAt: new Date("2026-09-17T16:00:00.000Z"),
          durationMinutes: 60,
          title: "Later",
          googleOrganizerEmail: "ada@example.edu",
        },
      });
      expect(tx.$queryRaw).toHaveBeenCalled();
      expect(db.scheduledMeeting.update).not.toHaveBeenCalled();
    });

    it("saves the edit's location, description and rooms on the continuation", async () => {
      await runFollowing({ location: " Rm 2 ", description: "", roomIds: ["r1"] });

      expect(makeRow.mock.calls[0]![1].overrides).toEqual({ location: "Rm 2", description: null, roomIds: ["r1"] });
    });

    it("leaves the parent's location, description and rooms to carry over when the edit sends none", async () => {
      await runFollowing();

      expect(makeRow.mock.calls[0]![1].overrides).toEqual({});
    });

    it("reconciles both rows and refreshes both rows' shares", async () => {
      await runFollowing();

      expect(reconcile.mock.calls.map((c) => c[0])).toEqual(["m1", "m-new"]);
      expect(vi.mocked(syncMeetingShares).mock.calls.map((c) => c[0]).sort()).toEqual(["m-new", "m1"]);
    });

    it("never creates a second row when another writer already adopted the new event", async () => {
      tx.scheduledMeeting.findFirst.mockResolvedValue({ id: "m-winner" });

      expect(await runFollowing()).toEqual({ ok: true });

      expect(tx.scheduledMeeting.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { externalEventId: "evt-new", status: { not: "Cancelled" } } }),
      );
      expect(makeRow).not.toHaveBeenCalled();
      expect(reconcile.mock.calls.map((c) => c[0])).toEqual(["m1", "m-winner"]);
    });

    it("keeps the winner when the unique index rejects the insert after a racing adoption", async () => {
      makeRow.mockRejectedValue(new Error("Unique constraint failed on externalEventId"));
      db.scheduledMeeting.findFirst.mockResolvedValue({ id: "m-winner" });

      expect(await runFollowing()).toEqual({ ok: true });

      expect(reconcile.mock.calls.map((c) => c[0])).toEqual(["m1", "m-winner"]);
    });

    it("leaves the new event for reconcile to adopt when the DALI write fails, and still reports success", async () => {
      makeRow.mockRejectedValue(new Error("db down"));

      expect(await runFollowing()).toEqual({ ok: true });

      expect(reconcile.mock.calls.map((c) => c[0])).toEqual(["m1"]);
      expect(console.error).toHaveBeenCalled();
      expect(create).toHaveBeenCalledTimes(1);
    });

    it("refuses when the viewer reached the event as a guest on their own calendar, writing nothing", async () => {
      vi.mocked(readEventForLink).mockResolvedValue(event({ organizerSelf: false }));

      const res = await runFollowing();

      expect(res).toEqual({ ok: false, error: CONTINUATION_NEEDS_ORGANIZER, status: 409 });
      expect(patch).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
      expect(makeRow).not.toHaveBeenCalled();
    });

    it("puts the original rule back when the new series can't be created", async () => {
      create.mockRejectedValue(new Error("Google events.insert failed (403): no"));

      const res = await runFollowing();

      expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
      expect(patch).toHaveBeenLastCalledWith(expect.objectContaining({ recurrenceRule: "FREQ=WEEKLY;BYDAY=TH" }));
      expect(makeRow).not.toHaveBeenCalled();
      expect(reconcile).not.toHaveBeenCalled();
    });

    it("creates nothing when the old series can't be cut", async () => {
      patch.mockRejectedValue(new Error("Google events.patch failed (403): no"));

      const res = await runFollowing();

      expect(res).toEqual({ ok: false, error: "BLOCKED", status: 409 });
      expect(create).not.toHaveBeenCalled();
    });

    it("needs the occurrence", async () => {
      const res = await runFollowing({ occurrenceStart: undefined });

      expect(res).toMatchObject({ ok: false, status: 400 });
      expect(patch).not.toHaveBeenCalled();
    });

    it("refuses a rule it can't cut before writing anything", async () => {
      const res = await runFollowing({}, meeting({ recurrenceRule: "BYDAY=TH" }));

      expect(res).toEqual({ ok: false, error: "This meeting's repeat rule can't be split", status: 400 });
      expect(patch).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });
  });
});

describe("cancelTrackedMeeting", () => {
  const cancel = (over: Partial<Parameters<typeof cancelTrackedMeeting>[0]> = {}) =>
    cancelTrackedMeeting({ meeting: meeting(), actorUserId: "viewer", scope: "all", ...over });

  it("is refused with the blocked copy when the viewer can't edit in Google", async () => {
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: false, message: "BLOCKED" });

    expect(await cancel()).toEqual({ ok: false, error: "BLOCKED", status: 409 });
    expect(del).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(reconcile).not.toHaveBeenCalled();
  });

  it("deletes the whole Google event for scope all, then reconciles", async () => {
    expect(await cancel({ sendUpdates: "all" })).toEqual({ ok: true });

    expect(del).toHaveBeenCalledWith({ linkId: "mine", calendarId: "primary", sendUpdates: "all", eventId: "evt1-master" });
    expect(del.mock.invocationCallOrder[0]).toBeLessThan(reconcile.mock.invocationCallOrder[0]!);
    expect(db.scheduledMeeting.update).not.toHaveBeenCalled();
  });

  it("deletes just the instance for scope this", async () => {
    await cancel({ scope: "this", occurrenceEventId: "evt1_20260917T150000Z" });

    expect(del).toHaveBeenCalledWith(expect.objectContaining({ eventId: "evt1_20260917T150000Z" }));
  });

  it("needs the instance id for scope this", async () => {
    expect(await cancel({ scope: "this" })).toEqual({
      ok: false,
      error: "occurrenceEventId is required for scope=this",
      status: 400,
    });
    expect(del).not.toHaveBeenCalled();
  });

  it("cuts the series for scope following", async () => {
    await cancel({ scope: "following", occurrenceStart: CUT });

    expect(patch).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "evt1-master", recurrenceRule: expect.stringContaining("UNTIL=20260917T145959Z") }),
    );
    expect(del).not.toHaveBeenCalled();
  });

  it("needs the occurrence for scope following", async () => {
    expect(await cancel({ scope: "following" })).toMatchObject({ ok: false, status: 400 });
  });

  it("returns a 409 and skips the reconcile when Google refuses the delete", async () => {
    del.mockRejectedValue(new Error("Google events.delete failed (403): no"));

    expect(await cancel()).toEqual({ ok: false, error: "BLOCKED", status: 409 });
    expect(reconcile).not.toHaveBeenCalled();
  });
});
