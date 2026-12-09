import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/calendar/lib/occurrence-keys.server", () => ({ rekeyOccurrences: vi.fn(async () => {}) }));
vi.mock("~/calendar/lib/meeting-events.server", () => ({
  recordMeetingCancelled: vi.fn(),
  recordMeetingCreated: vi.fn(async () => {}),
  recordMeetingUpdated: vi.fn(),
}));

import { rekeyOccurrences } from "~/calendar/lib/occurrence-keys.server";
import { recordMeetingCreated } from "~/calendar/lib/meeting-events.server";
import { createContinuationRow, type MeetingRow } from "~/calendar/lib/google-reconcile-apply.server";

const create = vi.fn();
const update = vi.fn();
const tx = { scheduledMeeting: { create, update } } as never;

const CUT = new Date("2026-10-20T14:00:00Z");
const spec = {
  externalEventId: "newevt",
  iCalUID: "newevt@google.com",
  selectedAt: new Date("2026-10-20T16:00:00Z"),
  durationMinutes: 45,
  recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
  title: "Later",
  googleOrganizerEmail: "ada@example.edu",
};

const parent = {
  id: "p",
  organizerId: "u-org",
  location: "Rm 1",
  description: "Agenda",
  rooms: [{ id: "r1" }],
  scopeType: "UserList",
  scopeId: null,
  participantUserIds: ["u-org", "u2"],
  guestEmails: ["out@example.edu"],
  meetingUrl: "https://meet.example.edu/x",
  videoProvider: "GoogleMeet",
  ownerCalendarEmail: "me@example.edu",
  organizerCalendarLinkId: "link1",
  organizerCalendarId: "primary",
  googleEventOrigin: "Tracked",
  meetingType: "Team",
  meetingTypeLabel: null,
  projectId: "proj1",
  notebookId: "nb1",
  attendanceMode: "Roster",
  isCoreMeeting: false,
  recordPrompt: true,
  googleAddedUserIds: ["u2"],
} as unknown as MeetingRow;

const run = (over: Record<string, unknown> = {}) =>
  createContinuationRow(tx, {
    parentId: "p",
    parent,
    spec,
    cut: CUT,
    shiftMs: 2 * 3_600_000,
    parentRule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z",
    transferred: false,
    fold: false,
    now: new Date("2026-10-14T16:00:00Z"),
    actor: { kind: "member", userId: "viewer" } as never,
    ...over,
  });

beforeEach(() => {
  vi.clearAllMocks();
  create.mockResolvedValue({ id: "c1" });
});

describe("createContinuationRow", () => {
  it("creates one row bound to the new event, sharing the parent's notebook, roster, scope, project and origin", async () => {
    expect(await run()).toMatchObject({ id: "c1" });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0].data).toMatchObject({
      externalEventId: "newevt",
      iCalUID: "newevt@google.com",
      selectedAt: spec.selectedAt,
      durationMinutes: 45,
      title: "Later",
      recurrenceRule: "FREQ=WEEKLY;BYDAY=TU",
      status: "Confirmed",
      googleEventOrigin: "Tracked",
      notebookId: "nb1",
      projectId: "proj1",
      scopeType: "UserList",
      participantUserIds: ["u-org", "u2"],
      guestEmails: ["out@example.edu"],
      googleAddedUserIds: ["u2"],
      organizerId: "u-org",
      continuesFromId: "p",
      location: "Rm 1",
      description: "Agenda",
      rooms: { connect: [{ id: "r1" }] },
    });
  });

  it("truncates the parent's rule and keeps its Google event id", async () => {
    await run();

    expect(update).toHaveBeenCalledWith({
      where: { id: "p" },
      data: { recurrenceRule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z" },
    });
  });

  it("moves the parent's keys at or after the cut onto the new row, shifted", async () => {
    await run();

    expect(rekeyOccurrences).toHaveBeenCalledWith("p", { kind: "move", toMeetingId: "c1", fromKey: CUT, shiftMs: 7_200_000 }, tx);
  });

  it("records the creation as the given actor and sends nothing to anyone", async () => {
    await run();

    expect(recordMeetingCreated).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ meetingId: "c1", source: "tracked_external", actor: { kind: "member", userId: "viewer" } }),
    );
  });

  it("lets the edit override location, description and rooms", async () => {
    await run({ overrides: { location: null, description: "New", roomIds: ["r2", "r3"] } });

    expect(create.mock.calls[0]![0].data).toMatchObject({
      location: null,
      description: "New",
      rooms: { connect: [{ id: "r2" }, { id: "r3" }] },
    });
  });

  it("hands the Google event id over to the continuation only when asked, and folds an emptied parent", async () => {
    await run({ transferred: true, fold: true, parentRule: null });

    expect(update).toHaveBeenCalledWith({
      where: { id: "p" },
      data: { externalEventId: null, status: "Cancelled", cancelReason: "Folded" },
    });
  });

  it("writes no snapshot for a tracked parent", async () => {
    await run();

    expect(create.mock.calls[0]![0].data.googleSnapshot).toBeUndefined();
  });
});
