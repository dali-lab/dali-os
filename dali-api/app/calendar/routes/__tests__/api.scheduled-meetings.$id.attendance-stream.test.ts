import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/db.server", () => ({ prisma: { scheduledMeeting: { findUnique: vi.fn() } } }));
vi.mock("~/calendar/lib/attendance-access.server", () => ({ getAttendanceCaps: vi.fn() }));
vi.mock("~/lib/sse.server", () => ({ busEventStream: vi.fn(() => new Response("stream", { status: 200 })) }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { busEventStream } from "~/lib/sse.server";
import { loader } from "../api.scheduled-meetings.$id.attendance-stream";

const get = () =>
  loader({ request: new Request("http://os.test/api/scheduled-meetings/m1/attendance-stream"), params: { id: "m1" } } as never) as Promise<Response>;
const caps = (canMark: boolean) => ({ canMark, canSeeTimes: false, isCoreOrAdmin: false, isOrganizer: false });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(prisma.scheduledMeeting.findUnique).mockResolvedValue({ id: "m1", organizerId: "org", projectId: "p1" } as never);
});

describe("attendance stream", () => {
  it("streams the meeting's attendance topic to someone who can mark", async () => {
    vi.mocked(getAttendanceCaps).mockResolvedValue(caps(true));
    expect((await get()).status).toBe(200);
    expect(vi.mocked(busEventStream).mock.calls[0]![1]).toEqual(["meeting-attendance:m1"]);
  });

  it("refuses an invitee who can't mark, and a missing meeting", async () => {
    vi.mocked(getAttendanceCaps).mockResolvedValue(caps(false));
    expect((await get()).status).toBe(403);
    vi.mocked(prisma.scheduledMeeting.findUnique).mockResolvedValueOnce(null);
    expect((await get()).status).toBe(404);
    expect(busEventStream).not.toHaveBeenCalled();
  });
});
