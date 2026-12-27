import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    scheduledMeeting: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: vi.fn((_req: Request, res: Response) => res),
  handlePreflight: vi.fn(() => null),
}));
vi.mock("~/lib/validate", () => ({ parseJson: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn() }));
vi.mock("~/calendar/lib/attendance-write.server", () => ({ setAttendanceStatus: vi.fn() }));
vi.mock("~/wallet/lib/wallet-token.server", () => ({
  memberIdFromToken: vi.fn(),
  verifyWalletToken: vi.fn(),
  walletTokensConfigured: vi.fn(),
  classifyWalletScanFailure: vi.fn(() => "signature-mismatch"),
}));

import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { parseJson } from "~/lib/validate";
import { resolvePhotoUrl } from "~/lib/photo";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { memberIdFromToken, verifyWalletToken, walletTokensConfigured } from "~/wallet/lib/wallet-token.server";
import { action } from "~/calendar/routes/api.scheduled-meetings.$id.scan-attendee";

const m = {
  scheduledMeeting: prisma.scheduledMeeting.findUnique as unknown as ReturnType<typeof vi.fn>,
  user: prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>,
};

function callAction() {
  const request = new Request("http://localhost/api/scheduled-meetings/m1/scan-attendee", {
    method: "POST",
  });
  return action({ request, params: { id: "m1" } } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "op1", type: "member" } } as never);
  vi.mocked(walletTokensConfigured).mockReturnValue(true);
  vi.mocked(parseJson).mockResolvedValue({ memberToken: "tok" } as never);
  m.scheduledMeeting.mockResolvedValue({
    id: "m1",
    organizerId: "op1",
    projectId: null,
    meetingType: "Group",
    selectedAt: new Date(),
    durationMinutes: 60,
  });
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(memberIdFromToken).mockReturnValue("u2");
  m.user.mockResolvedValue({
    id: "u2",
    firstName: "Ada",
    lastName: "Lovelace",
    photoUrl: "raw-key",
    walletPassSecret: "sec",
  });
  vi.mocked(verifyWalletToken).mockReturnValue({ ok: true, memberId: "u2" });
  vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "ok", changed: true } as never);
  vi.mocked(resolvePhotoUrl).mockResolvedValue("https://cdn/ada.jpg");
});

describe("scan-attendee action", () => {
  it("counts the scan for the occurrence on screen, not for now", async () => {
    vi.mocked(parseJson).mockResolvedValue({ memberToken: "tok", occurrence: "2026-09-17T15:00:00.000Z" } as never);
    await callAction();
    expect(setAttendanceStatus).toHaveBeenCalledWith(
      expect.objectContaining({ occurrenceStart: new Date("2026-09-17T15:00:00.000Z"), refuseCancelled: true }),
    );
  });

  it("falls back to now when the occurrence isn't a date", async () => {
    vi.mocked(parseJson).mockResolvedValue({ memberToken: "tok", occurrence: "next week" } as never);
    await callAction();
    const at = vi.mocked(setAttendanceStatus).mock.calls[0]![0].occurrenceStart!;
    expect(at.getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  it("passes a cancelled meeting's refusal back to the scanner", async () => {
    vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "invalid", error: "This meeting is cancelled" });
    const res = await callAction();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "This meeting is cancelled" });
  });

  it("marks the scanned member present and echoes their card", async () => {
    const res = await callAction();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      member: { id: "u2", firstName: "Ada", lastName: "Lovelace", photoUrl: "https://cdn/ada.jpg" },
    });
    // The operator (op1) is the markedBy; the member comes from the token.
    expect(setAttendanceStatus).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: expect.any(Date),
      userId: "u2",
      status: "Here",
      actorId: "op1",
      source: "Scan",
      addIfMissing: false,
      refuseCancelled: true,
    });
  });

  it("scans a SelfCheckIn all-lab event that has no meetingType", async () => {
    // Regression: the scan endpoint used to require a non-null meetingType and
    // 404'd ("Not found") these events, even though they carry a real roster and
    // the meeting page shows the scanner for them.
    m.scheduledMeeting.mockResolvedValue({
      id: "m1",
      organizerId: "op1",
      projectId: null,
      meetingType: null,
      attendanceMode: "SelfCheckIn",
      selectedAt: new Date(),
      durationMinutes: 60,
    });
    const res = await callAction();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
    expect(setAttendanceStatus).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: expect.any(Date),
      userId: "u2",
      status: "Here",
      actorId: "op1",
      source: "Scan",
      addIfMissing: false,
      refuseCancelled: true,
    });
  });

  it("admits an uninvited DALI member at a SelfCheckIn event", async () => {
    m.scheduledMeeting.mockResolvedValue({
      id: "m1",
      organizerId: "op1",
      projectId: null,
      attendanceMode: "SelfCheckIn",
    });
    m.user.mockResolvedValue({
      id: "u2",
      firstName: "Ada",
      lastName: "Lovelace",
      photoUrl: null,
      daliEmail: "ada@dali.dartmouth.edu",
      walletPassSecret: "sec",
    });
    const res = await callAction();
    expect(res.status).toBe(200);
    expect(setAttendanceStatus).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: expect.any(Date),
      userId: "u2",
      status: "Here",
      actorId: "op1",
      source: "Scan",
      addIfMissing: true,
      refuseCancelled: true,
    });
  });

  it("keeps a Roster meeting invite-only even for DALI members", async () => {
    m.scheduledMeeting.mockResolvedValue({
      id: "m1",
      organizerId: "op1",
      projectId: null,
      attendanceMode: "Roster",
    });
    m.user.mockResolvedValue({
      id: "u2",
      firstName: "Ada",
      lastName: "Lovelace",
      photoUrl: null,
      daliEmail: "ada@dali.dartmouth.edu",
      walletPassSecret: "sec",
    });
    await callAction();
    expect(setAttendanceStatus).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: expect.any(Date),
      userId: "u2",
      status: "Here",
      actorId: "op1",
      source: "Scan",
      addIfMissing: false,
      refuseCancelled: true,
    });
  });

  it("403s an operator who isn't organizer, Core, or a project member", async () => {
    m.scheduledMeeting.mockResolvedValue({
      id: "m1",
      organizerId: "someone-else",
      projectId: "p1",
      meetingType: "Group",
      selectedAt: new Date(),
      durationMinutes: 60,
    });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    const res = await callAction();
    expect(res.status).toBe(403);
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  // An operator scanning is the same authority as ticking the box by hand, and
  // the checklist route has never been window-gated — so a long-running event
  // must not start rejecting scans once it passes its scheduled end.
  it("still scans long after the scheduled end (no window gate)", async () => {
    m.scheduledMeeting.mockResolvedValue({
      id: "m1",
      organizerId: "op1",
      projectId: null,
      // Scheduled to end three hours ago — an event that ran long, or a later
      // occurrence of a recurring meeting whose selectedAt is months back.
      selectedAt: new Date(Date.now() - 4 * 60 * 60_000),
      durationMinutes: 60,
    });
    const res = await callAction();
    expect(res.status).toBe(200);
    expect(setAttendanceStatus).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: expect.any(Date),
      userId: "u2",
      status: "Here",
      actorId: "op1",
      source: "Scan",
      addIfMissing: false,
      refuseCancelled: true,
    });
  });

  it("400s a structurally invalid token without touching the DB", async () => {
    vi.mocked(memberIdFromToken).mockReturnValue(null);
    const res = await callAction();
    expect(res.status).toBe(400);
    expect(m.user).not.toHaveBeenCalled();
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("400s a revoked pass (signature no longer verifies)", async () => {
    vi.mocked(verifyWalletToken).mockReturnValue({ ok: false });
    const res = await callAction();
    expect(res.status).toBe(400);
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("propagates the not-invited error from the write", async () => {
    vi.mocked(setAttendanceStatus).mockResolvedValue({ kind: "invalid", error: "User was not invited to this meeting" });
    const res = await callAction();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "User was not invited to this meeting" });
  });

  it("503s when wallet check-in isn't configured", async () => {
    vi.mocked(walletTokensConfigured).mockReturnValue(false);
    const res = await callAction();
    expect(res.status).toBe(503);
    expect(setAttendanceStatus).not.toHaveBeenCalled();
  });

  it("forbids non-members", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      ok: true,
      user: { sub: "a1", type: "dartmouth" },
    } as never);
    vi.mocked(isLabMemberSession).mockResolvedValueOnce(false);
    const res = await callAction();
    expect(res.status).toBe(403);
  });

  it("is idempotent on a repeat scan (still ok)", async () => {
    await callAction();
    const res = await callAction();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });
});
