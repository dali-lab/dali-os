import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    scheduledMeeting: { findUnique: vi.fn() },
    meetingException: { findUnique: vi.fn() },
    notification: { findMany: vi.fn(async () => []) },
    user: { findUnique: vi.fn(async () => ({ timeZone: "America/New_York" })) },
    workingHoursDay: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(async () => false) }));
vi.mock("~/lib/cors", () => ({
  withCors: vi.fn((_req: Request, res: Response) => res),
  handlePreflight: vi.fn(() => null),
}));
vi.mock("~/calendar/lib/calendar-participants.server", () => ({
  loadParticipantOptions: vi.fn(async () => ({ users: [], groups: [], mentorPairs: [] })),
}));

vi.mock("~/calendar/lib/tracked-edit.server", () => ({ trackedEditAccess: vi.fn() }));
vi.mock("~/calendar/lib/meeting-notes-stream.server", () => ({ meetingNotesPlace: vi.fn(async () => null) }));

import { requireAuth } from "~/lib/auth";
import { meetingNotesPlace } from "~/calendar/lib/meeting-notes-stream.server";
import { prisma } from "~/lib/db.server";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import { loadParticipantOptions } from "~/calendar/lib/calendar-participants.server";
import { loader } from "~/calendar/routes/api.scheduled-meetings.$id.edit-context";

const findMeeting = prisma.scheduledMeeting.findUnique as unknown as ReturnType<typeof vi.fn>;
const findException = prisma.meetingException.findUnique as unknown as ReturnType<typeof vi.fn>;

const SELECTED = new Date("2026-09-10T15:00:00.000Z");
const MOVED = new Date("2026-09-10T19:00:00.000Z");

const meeting = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  title: "Sync",
  organizerId: "org1",
  status: "Confirmed",
  selectedAt: SELECTED,
  durationMinutes: 30,
  recurrenceRule: null,
  scopeType: "None",
  scopeId: null,
  participantUserIds: [],
  optionalUserIds: [],
  guestEmails: [],
  externalEventId: "gcal-1",
  location: null,
  description: null,
  rooms: [],
  ...over,
});

async function load() {
  const res = await loader({ request: new Request("http://localhost/x"), params: { id: "m1" } } as never);
  return (await res.json()) as { meeting: { startTime: string | null; durationMinutes: number } };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "org1", type: "member" } } as never);
  findMeeting.mockResolvedValue(meeting());
  findException.mockResolvedValue(null);
});

describe("edit-context notes", () => {
  it("is null for a meeting with no notes", async () => {
    expect(((await load()) as unknown as { notes: unknown }).notes).toBeNull();
  });

  it("names how many pages the meeting has and where they are filed", async () => {
    vi.mocked(meetingNotesPlace).mockResolvedValueOnce({
      count: 6,
      notebookId: "nb1",
      notebookTitle: "Sync",
      folderPath: "General › Meetings",
      path: "General › Meetings › Sync",
    });
    expect(((await load()) as unknown as { notes: unknown }).notes).toEqual({ count: 6, path: "General › Meetings" });
  });

  it("falls back to the notebook path when it sits at the top of its space", async () => {
    vi.mocked(meetingNotesPlace).mockResolvedValueOnce({
      count: 1,
      notebookId: "nb1",
      notebookTitle: "Sync",
      folderPath: "",
      path: "General › Sync",
    });
    expect(((await load()) as unknown as { notes: unknown }).notes).toEqual({ count: 1, path: "General › Sync" });
  });
});

describe("edit-context start time", () => {
  it("is the series start for a meeting nobody moved", async () => {
    expect((await load()).meeting.startTime).toBe(SELECTED.toISOString());
  });

  it("is the moved time for a one-off that was dragged, so saving Edit doesn't move Google back", async () => {
    findException.mockResolvedValue({ overrideStart: MOVED, overrideDurationMin: 45, cancelled: false });
    const body = await load();
    expect(body.meeting.startTime).toBe(MOVED.toISOString());
    expect(body.meeting.durationMinutes).toBe(45);
    expect(findException).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { scheduledMeetingId_originalStart: { scheduledMeetingId: "m1", originalStart: SELECTED } },
      }),
    );
  });

  it("keeps the meeting's own duration when the drag only changed the start", async () => {
    findException.mockResolvedValue({ overrideStart: MOVED, overrideDurationMin: null, cancelled: false });
    expect((await load()).meeting.durationMinutes).toBe(30);
  });

  it("ignores the exception of a repeating meeting, whose first occurrence isn't its edit time", async () => {
    findMeeting.mockResolvedValue(meeting({ recurrenceRule: "FREQ=WEEKLY" }));
    findException.mockResolvedValue({ overrideStart: MOVED, overrideDurationMin: null, cancelled: false });
    expect((await load()).meeting.startTime).toBe(SELECTED.toISOString());
    expect(findException).not.toHaveBeenCalled();
  });

  it("ignores a cancelled exception", async () => {
    findException.mockResolvedValue({ overrideStart: null, overrideDurationMin: null, cancelled: true });
    expect((await load()).meeting.startTime).toBe(SELECTED.toISOString());
  });
});

describe("edit-context editLockedReason", () => {
  const field = async (name: "editLockedReason" | "savesToGoogle") =>
    ((await load()) as unknown as { meeting: Record<string, unknown> }).meeting[name];
  const BLOCKED = "Time, title and guests come from another Google Calendar.";

  it("is null for a meeting DALI created, including a legacy row with no origin", async () => {
    findMeeting.mockResolvedValue(meeting({ googleEventOrigin: "Created" }));
    expect(await field("editLockedReason")).toBeNull();
    findMeeting.mockResolvedValue(meeting({ googleEventOrigin: null }));
    expect(await field("editLockedReason")).toBeNull();
    expect(await field("savesToGoogle")).toBe(false);
    expect(trackedEditAccess).not.toHaveBeenCalled();
  });

  it("carries the blocked copy for a tracked meeting the viewer can't edit in Google", async () => {
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: false, message: BLOCKED });
    findMeeting.mockResolvedValue(meeting({ googleEventOrigin: "Tracked" }));
    expect(await field("editLockedReason")).toBe(BLOCKED);
    expect(await field("savesToGoogle")).toBe(false);
    expect(trackedEditAccess).toHaveBeenCalledWith("m1", "org1");
  });

  it("applies to a split series DALI never created", async () => {
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: false, message: BLOCKED });
    findMeeting.mockResolvedValue(meeting({ googleEventOrigin: null, externalEventId: "gcal-1_R20260928T130000" }));
    expect(await field("editLockedReason")).toBe(BLOCKED);
  });

  it("is unlocked and says it saves to Google when the viewer's Google account can edit", async () => {
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: true, linkId: "l1", calendarId: "primary", stored: false });
    findMeeting.mockResolvedValue(meeting({ googleEventOrigin: "Tracked" }));
    expect(await field("editLockedReason")).toBeNull();
    expect(await field("savesToGoogle")).toBe(true);
  });
});

describe("edit-context optional guests", () => {
  it("returns the meeting's optional guests", async () => {
    findMeeting.mockResolvedValue(meeting({ participantUserIds: ["u1", "u2"], optionalUserIds: ["u2"] }));
    const res = (await load()) as unknown as { meeting: { optionalUserIds: string[] } };
    expect(res.meeting.optionalUserIds).toEqual(["u2"]);
  });

  it("asks for names of every invited and optional person, so none shows as an id", async () => {
    findMeeting.mockResolvedValue(meeting({ participantUserIds: ["u1", "u2"], optionalUserIds: ["u3"] }));
    await load();
    expect(loadParticipantOptions).toHaveBeenCalledWith(expect.any(Request), "org1", ["u1", "u2", "u3"]);
  });
});
