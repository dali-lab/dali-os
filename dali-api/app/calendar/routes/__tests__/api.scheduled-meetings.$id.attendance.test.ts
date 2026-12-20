import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: { scheduledMeeting: { findUnique: vi.fn() } },
}));
vi.mock("~/lib/cors", () => ({
  withCors: vi.fn((_req: Request, res: Response) => res),
  handlePreflight: vi.fn(() => null),
}));
vi.mock("~/calendar/lib/attendance-access.server", () => ({ getAttendanceCaps: vi.fn() }));
vi.mock("~/calendar/lib/attendance-write.server", () => ({ setAttendanceStatus: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { setAttendanceStatus, type AttendanceRow } from "~/calendar/lib/attendance-write.server";
import { action } from "../api.scheduled-meetings.$id.attendance";

const findMeeting = vi.mocked(prisma.scheduledMeeting.findUnique);

const typeless = {
  id: "m1",
  organizerId: "org-1",
  projectId: null,
  meetingType: null,
  notebookId: null,
  attendanceMode: "None",
  participantUserIds: [] as string[],
};

const caps = { canMark: true, canSeeTimes: true, isCoreOrAdmin: false, isOrganizer: true };

const row = (over: Partial<AttendanceRow> = {}): AttendanceRow => ({
  id: "a1",
  scheduledMeetingId: "m1",
  occurrenceStart: new Date("2026-09-24T15:00:00Z"),
  userId: "u2",
  status: "Here",
  present: true,
  late: false,
  arrivedAt: new Date("2026-09-24T15:02:00Z"),
  checkedInAt: new Date("2026-09-24T15:02:00Z"),
  markedAt: new Date("2026-09-24T15:02:00Z"),
  markedByUserId: "u2",
  absenceNote: null,
  source: "SelfCheckIn",
  ...over,
});

function post(body: Record<string, unknown> = { userId: "u2", present: true }) {
  return action({
    request: new Request("http://os.test/api/scheduled-meetings/m1/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: { id: "m1" },
  } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "org-1" } } as never);
  vi.mocked(getAttendanceCaps).mockResolvedValue(caps);
  vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "ok", row: row(), changed: true } as never);
  findMeeting.mockResolvedValue({ ...typeless, notebookId: "nb-1" } as never);
});

describe("POST /api/scheduled-meetings/:id/attendance", () => {
  it("404s a typeless meeting with no notebook, self check-in or guests", async () => {
    findMeeting.mockResolvedValue(typeless as never);
    expect((await post()).status).toBe(404);
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("admits a typeless meeting that has a notebook", async () => {
    expect((await post()).status).toBe(200);
    expect(setAttendanceStatus).toHaveBeenCalled();
  });

  it("403s someone who can't mark", async () => {
    vi.mocked(getAttendanceCaps).mockResolvedValue({ ...caps, canMark: false, isOrganizer: false });
    expect((await post()).status).toBe(403);
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("maps the old present boolean to Here or Not marked, as a marker", async () => {
    await post({ userId: "u2", present: true, occurrence: "2026-09-24T15:00:00.000Z" });
    expect(setAttendanceStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({
        meetingId: "m1",
        userId: "u2",
        status: "Here",
        occurrenceStart: new Date("2026-09-24T15:00:00.000Z"),
        actorId: "org-1",
        actorIsCoreOrAdmin: false,
        source: "Marker",
      }),
    );
    await post({ userId: "u2", present: false });
    expect(setAttendanceStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: null, occurrenceStart: null }));
  });

  it("passes status, late, arrival, note, reason and the expected status through", async () => {
    await post({
      userId: "u2",
      status: "here",
      late: true,
      arrivedAt: "2026-09-24T15:20:00.000Z",
      note: "Bus",
      reason: "Forgot to scan",
      expectedStatus: null,
      occurrenceStart: "2026-09-24T15:00:00.000Z",
    });
    expect(setAttendanceStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: "Here",
        late: true,
        arrivedAt: new Date("2026-09-24T15:20:00.000Z"),
        note: "Bus",
        reason: "Forgot to scan",
        expectedStatus: null,
        occurrenceStart: new Date("2026-09-24T15:00:00.000Z"),
      }),
    );
    await post({ userId: "u2", status: "excused", expectedStatus: "absent" });
    expect(setAttendanceStatus).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "Excused", expectedStatus: "Absent", late: undefined, note: undefined }),
    );
  });

  it("400s a body that changes nothing or has an unknown status", async () => {
    expect((await post({ userId: "u2" })).status).toBe(400);
    expect((await post({ userId: "u2", status: "late" })).status).toBe(400);
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("409s with the current row when someone else marked first", async () => {
    vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "conflict", current: row({ markedByUserId: "ada" }) });
    const res = await post({ userId: "u2", status: "absent", expectedStatus: null });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "conflict", current: { status: "Here", markedByUserId: "ada" } });
  });

  it("403s with the deadline once changes have closed", async () => {
    vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "window_closed", endsAt: new Date("2026-10-01T16:00:00Z") });
    const res = await post();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "change_window_closed", endsAt: "2026-10-01T16:00:00.000Z" });
  });

  it("returns someone else's times only to people who can see times", async () => {
    vi.mocked(getAttendanceCaps).mockResolvedValue({ ...caps, canSeeTimes: false, isOrganizer: false });
    const hidden = await (await post()).json();
    expect(hidden.attendance).toMatchObject({ status: "Here", checkedInAt: null, arrivedAt: null, markedAt: null });

    vi.mocked(getAttendanceCaps).mockResolvedValue(caps);
    const shown = await (await post()).json();
    expect(shown.attendance).toMatchObject({ checkedInAt: "2026-09-24T15:02:00.000Z" });
  });

  it("400s when the person isn't on the roster", async () => {
    vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "invalid", error: "User was not invited to this meeting" });
    const res = await post();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "User was not invited to this meeting" });
  });
});
