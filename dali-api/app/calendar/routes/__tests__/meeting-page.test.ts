import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectToPortalUnlessLabMember: vi.fn(async () => null),
  isLabMemberSession: vi.fn(async () => true),
}));
vi.mock("~/lib/roles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/roles")>()),
  getUserRoles: vi.fn(),
  isProjectMember: vi.fn(),
}));
vi.mock("~/wallet/lib/wallet-token.server", () => ({ walletTokensConfigured: () => false }));
vi.mock("~/lib/display-scan.server", () => ({
  getActiveDisplayScan: vi.fn(),
  startDisplayScan: vi.fn(),
  stopDisplayScan: vi.fn(),
}));
vi.mock("~/calendar/lib/simple-filing.server", () => ({ simpleFilingEnabled: vi.fn(async () => false) }));
vi.mock("~/calendar/lib/meeting-notes-stream.server", () => ({ loadNotesStream: vi.fn() }));
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ reconcileForPageLoad: vi.fn(async () => {}) }));
vi.mock("~/calendar/lib/google-sync-state.server", () => ({
  loadGoogleSyncState: vi.fn(async () => null),
  keepMaybeDeletedMeeting: vi.fn(),
  cancelMaybeDeletedMeeting: vi.fn(),
}));
vi.mock("~/calendar/lib/tracked-edit.server", () => ({ trackedEditAccess: vi.fn() }));
vi.mock("qrcode", () => ({ default: { toString: vi.fn().mockResolvedValue("<svg/>") } }));
vi.mock("~/calendar/lib/attendance-access.server", () => ({ getAttendanceCaps: vi.fn() }));
vi.mock("~/calendar/lib/attendance-panel.server", () => ({ loadAttendancePanel: vi.fn() }));

import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getUserRoles, isProjectMember } from "~/lib/roles";
import {
  cancelMaybeDeletedMeeting,
  keepMaybeDeletedMeeting,
  loadGoogleSyncState,
} from "~/calendar/lib/google-sync-state.server";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import { reconcileForPageLoad } from "~/calendar/lib/google-reconcile.server";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";
import { loadNotesStream } from "~/calendar/lib/meeting-notes-stream.server";
import { getActiveDisplayScan, startDisplayScan, stopDisplayScan } from "~/lib/display-scan.server";
import { action, loader } from "~/calendar/routes/calendar.meeting.$id";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { loadAttendancePanel } from "~/calendar/lib/attendance-panel.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const mockAuth = requireAuth as ReturnType<typeof vi.fn>;
const mockRoles = getUserRoles as ReturnType<typeof vi.fn>;
const mockIsProjectMember = isProjectMember as ReturnType<typeof vi.fn>;

function meeting(over: Record<string, unknown> = {}) {
  return {
    id: "m1",
    title: "Weekly sync",
    organizerId: "organizer-1",
    meetingType: "Team",
    meetingTypeLabel: null,
    attendanceMode: "Roster",
    projectId: "p1",
    selectedAt: new Date("2026-01-05T15:00:00.000Z"),
    createdAt: new Date("2026-01-01T12:00:00.000Z"),
    durationMinutes: 60,
    recurrenceRule: null,
    externalEventId: null,
    exceptions: [],
    status: "Scheduled",
    scopeType: "Project",
    isCoreMeeting: false,
    meetingUrl: null,
    participantUserIds: ["member-1"],
    organizer: { firstName: "Ada", lastName: "Lovelace" },
    // The case this is all about: a meeting that predates meeting notes.
    notePages: [],
    ...over,
  };
}

function load(query = "") {
  return loader({
    request: new Request(`http://localhost/calendar/meeting/m1${query}`),
    params: { id: "m1" },
    context: {},
  } as never) as Promise<{ canAddNote: boolean; notePageId: string | null }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: true });
  mockIsProjectMember.mockResolvedValue(false);
  mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting());
  mockPrisma.meetingTimeProposal.findMany.mockResolvedValue([]);
  mockPrisma.meetingAttendance.findFirst.mockResolvedValue({ id: "row" });
  mockPrisma.meetingAttendance.findMany.mockResolvedValue([{ userId: "member-1" }]);
  vi.mocked(getAttendanceCaps).mockResolvedValue({ canMark: false, canSeeTimes: false, isCoreOrAdmin: false, isOrganizer: false });
  vi.mocked(loadAttendancePanel).mockResolvedValue({
    rows: [{ userId: "member-1", status: null }],
  } as never);
});

describe("meeting page — attendance panel", () => {
  it("loads the panel for this occurrence with the viewer's own caps", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    const caps = { canMark: true, canSeeTimes: true, isCoreOrAdmin: false, isOrganizer: true };
    vi.mocked(getAttendanceCaps).mockResolvedValue(caps);
    const d = (await load()) as unknown as { panel: unknown; viewerPresent: boolean };
    expect(getAttendanceCaps).toHaveBeenCalledWith(
      { ok: true, user: { sub: "organizer-1", type: "member" } },
      expect.objectContaining({ id: "m1", organizerId: "organizer-1", projectId: "p1" }),
      { request: expect.any(Request) },
    );
    expect(loadAttendancePanel).toHaveBeenCalledWith({
      meeting: expect.objectContaining({ id: "m1" }),
      occurrence: expect.objectContaining({ originalStart: new Date("2026-01-05T15:00:00.000Z") }),
      viewerId: "organizer-1",
      caps,
    });
    expect(d.panel).toEqual({ rows: [{ userId: "member-1", status: null }] });
    expect(d.viewerPresent).toBe(false);
  });

  it("offers Can't make it to an invitee before the start, not to the organizer or after it starts", async () => {
    const future = new Date(Date.now() + 2 * 86_400_000);
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ selectedAt: future }));
    const canRequest = async (sub: string) => {
      mockAuth.mockResolvedValue({ ok: true, user: { sub, type: "member" } });
      return ((await load()) as unknown as { canRequestExcuse: boolean }).canRequestExcuse;
    };
    expect(await canRequest("member-1")).toBe(true);
    expect(await canRequest("organizer-1")).toBe(false);
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting());
    expect(await canRequest("member-1")).toBe(false);
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ selectedAt: future, status: "Cancelled" }));
    expect(await canRequest("member-1")).toBe(false);
  });

  it("says the viewer is present only when their own row is Here", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    vi.mocked(loadAttendancePanel).mockResolvedValue({ rows: [{ userId: "member-1", status: "Here" }] } as never);
    expect(((await load()) as unknown as { viewerPresent: boolean }).viewerPresent).toBe(true);
  });
});

describe("meeting page — Google refresh", () => {
  it("refreshes the meeting from Google before reading it, so the page shows Google's version", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    const order: string[] = [];
    vi.mocked(reconcileForPageLoad).mockImplementationOnce(async () => void order.push("reconcile"));
    mockPrisma.scheduledMeeting.findUnique.mockImplementationOnce(async () => (order.push("read"), meeting()));
    await load();
    expect(reconcileForPageLoad).toHaveBeenCalledWith("m1");
    expect(order).toEqual(["reconcile", "read"]);
  });

  it("does not refresh for a signed-out visitor", async () => {
    mockAuth.mockResolvedValue({ ok: false });
    await load().catch(() => {});
    expect(reconcileForPageLoad).not.toHaveBeenCalled();
  });
});

describe("meeting page — tracked edits", () => {
  const fields = async () =>
    (await load()) as unknown as { editLockedReason: string | null; savesToGoogle: boolean };
  const organizer = () => mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });

  it("carries the blocked copy when the viewer can't edit the tracked event in Google", async () => {
    organizer();
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ googleEventOrigin: "Tracked", externalEventId: "g1" }));
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: false, message: "Time, title and guests come from another Google Calendar." });

    expect(await fields()).toMatchObject({
      editLockedReason: "Time, title and guests come from another Google Calendar.",
      savesToGoogle: false,
    });
    expect(trackedEditAccess).toHaveBeenCalledWith("m1", "organizer-1");
  });

  it("unlocks Edit and says it saves to Google when the viewer can edit", async () => {
    organizer();
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ googleEventOrigin: "Tracked", externalEventId: "g1" }));
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: true, linkId: "l", calendarId: "primary", stored: false });

    expect(await fields()).toMatchObject({ editLockedReason: null, savesToGoogle: true });
  });

  it("asks nothing of Google for a meeting DALI created", async () => {
    organizer();
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ googleEventOrigin: "Created", externalEventId: "g1" }));

    expect(await fields()).toMatchObject({ editLockedReason: null, savesToGoogle: false });
    expect(trackedEditAccess).not.toHaveBeenCalled();
  });

  it("asks nothing of Google for a viewer who can't edit the meeting anyway", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ googleEventOrigin: "Tracked", externalEventId: "g1" }));

    expect(await fields()).toMatchObject({ editLockedReason: null });
    expect(trackedEditAccess).not.toHaveBeenCalled();
  });
});

describe("meeting page — notes stream", () => {
  const stream = { notebook: null, audience: null, rows: [], earlierCount: 0, showingEarlier: false };

  it("loads nothing with the flag off", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    const d = (await load()) as unknown as { notesStream: unknown };
    expect(d.notesStream).toBeNull();
    expect(loadNotesStream).not.toHaveBeenCalled();
  });

  it("hands the viewer's stream to the page with the flag on", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    vi.mocked(simpleFilingEnabled).mockResolvedValueOnce(true);
    vi.mocked(loadNotesStream).mockResolvedValueOnce(stream);
    const d = (await load("?occurrence=2026-01-12T15:00:00.000Z")) as unknown as {
      notesStream: unknown;
      earlierSearch: string;
    };
    expect(d.notesStream).toBe(stream);
    expect(loadNotesStream).toHaveBeenCalledWith(
      expect.objectContaining({ meetingId: "m1", viewerId: "organizer-1", earlier: false }),
    );
    expect(new URLSearchParams(d.earlierSearch).get("earlier")).toBe("1");
    expect(new URLSearchParams(d.earlierSearch).get("occurrence")).toBe("2026-01-12T15:00:00.000Z");
  });

  it("asks for the longer history when the viewer chose to see earlier weeks", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    vi.mocked(simpleFilingEnabled).mockResolvedValueOnce(true);
    vi.mocked(loadNotesStream).mockResolvedValueOnce(stream);
    await load("?earlier=1");
    expect(loadNotesStream).toHaveBeenCalledWith(expect.objectContaining({ earlier: true }));
  });
});

describe("meeting page — one occurrence of a recurring meeting", () => {
  const weekly = () =>
    meeting({
      recurrenceRule: "FREQ=WEEKLY",
      notePages: [
        { id: "note-wk1", meetingOccurrenceStart: new Date("2026-01-05T15:00:00.000Z") },
        { id: "note-wk2", meetingOccurrenceStart: new Date("2026-01-12T15:00:00.000Z") },
      ],
    });

  it("opens the requested week's note and roster, with its neighbours", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(weekly());

    const d = (await load("?occurrence=2026-01-12T15:00:00.000Z")) as unknown as {
      notePageId: string | null;
      occurrenceStart: string;
      prevOccurrence: { start: string } | null;
      nextOccurrence: { start: string } | null;
    };

    expect(d.notePageId).toBe("note-wk2");
    expect(d.occurrenceStart).toBe("2026-01-12T15:00:00.000Z");
    expect(d.prevOccurrence?.start).toBe("2026-01-05T15:00:00.000Z");
    expect(d.nextOccurrence?.start).toBe("2026-01-19T15:00:00.000Z");
    // Week 2's roster, made on the spot from the invite list.
    expect(mockPrisma.meetingAttendance.createMany).toHaveBeenCalledWith({
      data: [
        { scheduledMeetingId: "m1", occurrenceStart: new Date("2026-01-12T15:00:00.000Z"), userId: "member-1" },
        { scheduledMeetingId: "m1", occurrenceStart: new Date("2026-01-12T15:00:00.000Z"), userId: "organizer-1" },
      ],
      skipDuplicates: true,
    });
    expect(mockPrisma.meetingAttendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { scheduledMeetingId: "m1", occurrenceStart: new Date("2026-01-12T15:00:00.000Z") },
      }),
    );
  });

  it("offers to start a week's note once the meeting keeps notes", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(weekly());

    const d = (await load("?occurrence=2026-01-19T15:00:00.000Z")) as unknown as {
      notePageId: string | null;
      canOpenNote: boolean;
    };

    expect(d.notePageId).toBeNull();
    expect(d.canOpenNote).toBe(true);
  });
});

describe("meeting page — a trashed series notebook", () => {
  const notebookOf = (archivedAt: Date | null) => ({ id: "nb1", title: "Sync notes", archivedAt });

  it("reads only live notes, shows no notebook and nothing to open while it is in Trash", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ notebookId: "nb1", notebook: notebookOf(new Date("2026-01-10T00:00:00.000Z")), notePages: [] }),
    );

    const d = (await load()) as unknown as { notebook: { id: string } | null; canOpenNote: boolean };

    expect(d.notebook).toBeNull();
    expect(d.canOpenNote).toBe(false);
    expect(mockPrisma.scheduledMeeting.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ notePages: expect.objectContaining({ where: { archivedAt: null } }) }),
      }),
    );
  });

  it("links the notebook again once it is restored", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ notebookId: "nb1", notebook: notebookOf(null), notePages: [] }),
    );

    const d = (await load()) as unknown as { notebook: { id: string; title: string } | null; canOpenNote: boolean };

    expect(d.notebook).toEqual({ id: "nb1", title: "Sync notes" });
    expect(d.canOpenNote).toBe(true);
  });
});

describe("meeting page — Core label", () => {
  it.each([true, false])("shows the stored isCoreMeeting column (%s)", async (isCoreMeeting) => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ notebookId: "nb1", isCoreMeeting }));

    const d = (await load()) as unknown as { isCoreMeeting: boolean };

    expect(d.isCoreMeeting).toBe(isCoreMeeting);
  });
});

describe("meeting page — adding a note after the fact", () => {
  it("offers it to the organizer of a note-less meeting", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    const d = await load();
    expect(d.notePageId).toBeNull();
    expect(d.canAddNote).toBe(true);
  });

  it("offers it to Core", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "core-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: true, isLabMember: true, isCurrentMember: true });
    expect((await load()).canAddNote).toBe(true);
  });

  it("withholds it from a project member, who may mark attendance but not file the doc", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockIsProjectMember.mockResolvedValue(true);
    expect((await load()).canAddNote).toBe(false);
  });

  it("withholds it from a plain invitee", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    expect((await load()).canAddNote).toBe(false);
  });

  it("offers a participant the start-a-note affordance once the series has a notebook", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ notebookId: "nb-1", notebook: { id: "nb-1", title: "Weekly" } }),
    );
    const d = (await load()) as unknown as { canAddNote: boolean; canStartNote: boolean };
    expect(d.canStartNote).toBe(true);
    expect(d.canAddNote).toBe(false);
  });

  it("offers a participant the affordance once a previous note exists", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(
      meeting({ notePages: [{ id: "n1", meetingOccurrenceStart: new Date("2025-12-29T15:00:00.000Z") }] }),
    );
    expect(((await load()) as unknown as { canStartNote: boolean }).canStartNote).toBe(true);
  });

  it("withholds it from a participant when the series has no notebook and no notes", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    expect(((await load()) as unknown as { canStartNote: boolean }).canStartNote).toBe(false);
  });
});

describe("meeting page — turning on self check-in later", () => {
  function enable() {
    const body = new FormData();
    body.set("intent", "enable-self-check-in");
    return action({
      request: new Request(`http://localhost/calendar/meeting/m1`, { method: "POST", body }),
      params: { id: "m1" },
      context: {},
    } as never) as Promise<Response>;
  }

  beforeEach(() => {
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
    mockPrisma.meetingAttendance.createMany.mockResolvedValue({ count: 0 });
  });

  it("offers it to an organizer who may create self check-in events", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: true, canViewForms: true });
    expect(((await load()) as unknown as { canEnableSelfCheckIn: boolean }).canEnableSelfCheckIn).toBe(true);
  });

  it("switches the mode and backfills the roster", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: true, canViewForms: true });
    const res = await enable();
    expect(res.status).toBe(200);
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { attendanceMode: "SelfCheckIn", selfCheckInSince: expect.any(Date) },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "meeting.updated",
      entityId: "m1",
      actor: { kind: "member", userId: "organizer-1" },
      data: { scope: "fields", field: "attendance_mode" },
      request: undefined,
    });
    const occurrenceStart = new Date("2026-01-05T15:00:00.000Z");
    expect(mockPrisma.meetingAttendance.createMany).toHaveBeenCalledWith({
      data: [
        { scheduledMeetingId: "m1", occurrenceStart, userId: "member-1" },
        { scheduledMeetingId: "m1", occurrenceStart, userId: "organizer-1" },
      ],
      skipDuplicates: true,
    });
  });

  it("refuses an organizer without the self check-in role", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: true, canViewForms: false });
    expect((await enable()).status).toBe(403);
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
  });

  it("refuses a project member who isn't the organizer", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: true, canViewForms: true });
    expect((await enable()).status).toBe(403);
  });
});

describe("meeting page — turning self check-in off", () => {
  function disable() {
    const body = new FormData();
    body.set("intent", "disable-self-check-in");
    return action({
      request: new Request(`http://localhost/calendar/meeting/m1`, { method: "POST", body }),
      params: { id: "m1" },
      context: {},
    } as never) as Promise<Response>;
  }

  beforeEach(() => {
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ attendanceMode: "SelfCheckIn" }));
  });

  it("offers it to the organizer on a self check-in meeting, and not to an invitee", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    const organizerView = (await load()) as unknown as { canDisableSelfCheckIn: boolean; canEnableSelfCheckIn: boolean };
    expect(organizerView).toMatchObject({ canDisableSelfCheckIn: true, canEnableSelfCheckIn: false });
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    expect(((await load()) as unknown as { canDisableSelfCheckIn: boolean }).canDisableSelfCheckIn).toBe(false);
  });

  it("is not offered once the meeting is already off", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting());
    expect(((await load()) as unknown as { canDisableSelfCheckIn: boolean }).canDisableSelfCheckIn).toBe(false);
  });

  it("switches back to marking, clears the switch-on time and ends the door-display scan", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: true, canViewForms: false });
    const res = await disable();
    expect(res.status).toBe(200);
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { attendanceMode: "Roster", selfCheckInSince: null },
    });
    expect(stopDisplayScan).toHaveBeenCalledWith("m1");
    expect(mockPrisma.meetingAttendance.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.meetingAttendance.deleteMany).not.toHaveBeenCalled();
  });

  it("lets Core turn it off", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "core-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: true, isLabMember: true, isCurrentMember: true, canViewForms: true });
    expect((await disable()).status).toBe(200);
  });

  it("refuses a project member who isn't the organizer", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: true, canViewForms: true });
    expect((await disable()).status).toBe(403);
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(stopDisplayScan).not.toHaveBeenCalled();
  });

  it("404s a cancelled meeting", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ status: "Cancelled" }));
    expect((await disable()).status).toBe(404);
  });
});

describe("meeting page — silencing the record prompt", () => {
  function silence() {
    const body = new FormData();
    body.set("intent", "recordPrompt");
    return action({
      request: new Request(`http://localhost/calendar/meeting/m1`, { method: "POST", body }),
      params: { id: "m1" },
      context: {},
    } as never) as Promise<Response>;
  }

  beforeEach(() => {
    mockPrisma.scheduledMeeting.update.mockResolvedValue({});
  });

  it("lets the organizer turn it off through the meeting owner", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false });
    expect((await silence()).status).toBe(200);
    expect(mockPrisma.scheduledMeeting.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { recordPrompt: false } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      prisma,
      expect.objectContaining({ type: "meeting.updated", data: { scope: "fields", field: "record_prompt" } }),
    );
  });

  it("refuses someone who is neither the organizer nor Core, and emits nothing", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false });
    expect((await silence()).status).toBe(403);
    expect(mockPrisma.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("meeting page — attendance tracking from iPad", () => {
  const occurrenceStart = "2026-01-05T15:00:00.000Z";
  function toggle(intent: string) {
    const body = new FormData();
    body.set("intent", intent);
    body.set("occurrenceStart", occurrenceStart);
    return action({
      request: new Request(`http://localhost/calendar/meeting/m1`, { method: "POST", body }),
      params: { id: "m1" },
      context: {},
    } as never) as Promise<Response>;
  }
  const ipadScan = async () => ((await load()) as unknown as { ipadScan: unknown }).ipadScan;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-01-05T14:00:00.000Z") });
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    vi.mocked(getActiveDisplayScan).mockResolvedValue(null);
    vi.mocked(startDisplayScan).mockResolvedValue({ ok: true, expiresAt: new Date(), displaced: null });
  });
  afterEach(() => vi.useRealTimers());

  it("offers it to the organizer", async () => {
    expect(await ipadScan()).toEqual({ on: false, busyWith: null, busyHref: null, ended: false });
  });

  it("shows it on for the occurrence that has the iPads", async () => {
    vi.mocked(getActiveDisplayScan).mockResolvedValue({
      meetingId: "m1",
      occurrenceStart: new Date(occurrenceStart),
      title: "Weekly sync",
      start: null,
      end: null,
      isEvent: false,
      startedBy: null,
      expiresAt: new Date(),
    });
    expect(await ipadScan()).toMatchObject({ on: true, busyWith: null });
  });

  it("names the other event holding the iPads", async () => {
    vi.mocked(getActiveDisplayScan).mockResolvedValue({
      meetingId: "m2",
      occurrenceStart: new Date(occurrenceStart),
      title: "Lab night",
      start: null,
      end: null,
      isEvent: true,
      startedBy: null,
      expiresAt: new Date(),
    });
    expect(await ipadScan()).toMatchObject({
      on: false,
      busyWith: "Lab night",
      busyHref: `/calendar/meeting/m2?occurrence=${encodeURIComponent(occurrenceStart)}`,
    });
  });

  it("takes the iPads over from the other event", async () => {
    vi.mocked(startDisplayScan).mockResolvedValue({ ok: true, expiresAt: new Date(), displaced: "Lab night" });
    const res = await toggle("takeover-ipad-scan");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, displaced: "Lab night" });
    expect(startDisplayScan).toHaveBeenCalledWith("m1", new Date(occurrenceStart), "organizer-1", {
      takeOver: true,
    });
  });

  it("withholds it from a project member", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockIsProjectMember.mockResolvedValue(true);
    expect(await ipadScan()).toBeNull();
    expect((await toggle("start-ipad-scan")).status).toBe(403);
    expect(startDisplayScan).not.toHaveBeenCalled();
  });

  it("starts and stops scanning for this occurrence", async () => {
    expect((await toggle("start-ipad-scan")).status).toBe(200);
    expect(startDisplayScan).toHaveBeenCalledWith("m1", new Date(occurrenceStart), "organizer-1", {
      takeOver: false,
    });
    expect((await toggle("stop-ipad-scan")).status).toBe(200);
    expect(stopDisplayScan).toHaveBeenCalledWith("m1");
  });

  it("passes through a refusal while another event has the iPads", async () => {
    vi.mocked(startDisplayScan).mockResolvedValue({ ok: false, error: "busy", status: 409 });
    expect((await toggle("start-ipad-scan")).status).toBe(409);
  });
});

describe("meeting page — access gate", () => {
  const status = async () => {
    const err = await load().catch((e) => e);
    return err instanceof Response ? err.status : "returned";
  };

  beforeEach(() => {
    vi.mocked(getActiveDisplayScan).mockResolvedValue(null);
  });

  it("404s a missing meeting", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(null);
    expect(await status()).toBe(404);
    expect(mockPrisma.meetingAttendance.findMany).not.toHaveBeenCalled();
  });

  it("opens a cancelled meeting read-only to someone who could open it before", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ status: "Cancelled" }));
    const d = (await load()) as unknown as Record<string, unknown>;
    expect(d).toMatchObject({
      cancelled: true,
      canAddNote: false,
      canStartNote: false,
      canInvite: false,
      canAddWhiteboard: false,
      canSetProject: false,
      ipadScan: null,
      checkInUrl: null,
      proposals: [],
    });
    expect(mockPrisma.meetingAttendance.createMany).not.toHaveBeenCalled();
  });

  it("still 404s a cancelled meeting for a lab member who was never invited", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "stranger-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ status: "Cancelled" }));
    expect(await status()).toBe(404);
  });

  it("does not offer self check-in setup on a cancelled meeting", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: true, isLabMember: true, isCurrentMember: true, canViewForms: true });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ status: "Cancelled" }));
    expect(((await load()) as unknown as { canEnableSelfCheckIn: boolean }).canEnableSelfCheckIn).toBe(false);
  });

  it("404s a lab member who is not invited, does not manage it, and it is not lab-wide", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "stranger-1", type: "member" } });
    expect(await status()).toBe(404);
  });

  it("opens a lab-wide meeting read-only to any lab member", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "stranger-1", type: "member" } });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ scopeType: "None", projectId: null }));
    const d = (await load()) as unknown as { canManage: boolean };
    expect(d.canManage).toBe(false);
  });

  it("keeps an uninvited alum out of a lab-wide meeting", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "stranger-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: false, isLabMember: true, isCurrentMember: false });
    mockPrisma.scheduledMeeting.findUnique.mockResolvedValue(meeting({ scopeType: "None", projectId: null }));
    await expect(load()).rejects.toMatchObject({ status: 404 });
  });

  it("lets a project member in and manage, checking membership with the request", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "stranger-1", type: "member" } });
    mockIsProjectMember.mockResolvedValue(true);
    const d = (await load()) as unknown as { canManage: boolean };
    expect(d.canManage).toBe(true);
    expect(mockIsProjectMember).toHaveBeenCalledWith("stranger-1", "p1", expect.any(Request));
    expect(mockPrisma.meetingTimeProposal.findMany).toHaveBeenCalled();
  });

  it("does not read proposals or the door-display scan for a plain invitee", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    await load();
    expect(mockPrisma.meetingTimeProposal.findMany).not.toHaveBeenCalled();
    expect(getActiveDisplayScan).not.toHaveBeenCalled();
  });

  it("passes the request to getUserRoles", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    await load();
    expect(mockRoles).toHaveBeenCalledWith("member-1", expect.any(Request));
  });

  it("names whoever is recording right now", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    mockPrisma.meetingRecording.findMany.mockResolvedValue([{ id: "rec1", userId: "u9", status: "Recording" }]);
    mockPrisma.user.findUnique.mockResolvedValue({ firstName: "Ada", lastName: "Lovelace", daliEmail: null });
    const d = (await load()) as unknown as { liveRecordingName: string | null; activeRecording: { id: string } | null };
    expect(d.liveRecordingName).toBe("Ada Lovelace");
    expect(d.activeRecording).toEqual({ id: "rec1", userId: "u9" });
  });
});

describe("meeting page — Google sync rows", () => {
  const post = (intent: string) => {
    const body = new FormData();
    body.set("intent", intent);
    return action({
      request: new Request("http://localhost/calendar/meeting/m1", { method: "POST", body }),
      params: { id: "m1" },
      context: {},
    } as never) as Promise<Response>;
  };

  it("loads the sync state for the viewer, with Core passed through", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    mockRoles.mockResolvedValue({ isCore: true, isCurrentMember: true });
    const state = { updated: null, continuation: null, unreachable: null, maybeDeleted: { text: "x" } };
    vi.mocked(loadGoogleSyncState).mockResolvedValueOnce(state);
    expect(await load()).toMatchObject({ googleSync: state });
    expect(loadGoogleSyncState).toHaveBeenCalledWith({ meetingId: "m1", viewerId: "organizer-1", isCore: true });
  });

  it("keeps a maybe-deleted meeting for the signed-in viewer", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    vi.mocked(keepMaybeDeletedMeeting).mockResolvedValue({ ok: true });
    expect((await post("keep-maybe-deleted")).status).toBe(200);
    expect(keepMaybeDeletedMeeting).toHaveBeenCalledWith("m1", "organizer-1");
    expect(cancelMaybeDeletedMeeting).not.toHaveBeenCalled();
  });

  it("cancels a maybe-deleted meeting for the signed-in viewer", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "organizer-1", type: "member" } });
    vi.mocked(cancelMaybeDeletedMeeting).mockResolvedValue({ ok: true });
    expect((await post("cancel-maybe-deleted")).status).toBe(200);
    expect(cancelMaybeDeletedMeeting).toHaveBeenCalledWith("m1", "organizer-1");
  });

  it("returns the refusal from the action", async () => {
    mockAuth.mockResolvedValue({ ok: true, user: { sub: "member-1", type: "member" } });
    vi.mocked(cancelMaybeDeletedMeeting).mockResolvedValue({ ok: false, error: "Forbidden", status: 403 });
    const res = await post("cancel-maybe-deleted");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Forbidden" });
  });
});
