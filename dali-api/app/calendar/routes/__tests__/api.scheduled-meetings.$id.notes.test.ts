import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: () => new Response("forbidden", { status: 403 }),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/calendar/lib/meeting-notes-stream.server", () => ({ meetingNotesPlace: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { meetingNotesPlace } from "~/calendar/lib/meeting-notes-stream.server";
import { loader } from "../api.scheduled-meetings.$id.notes";

const findMeeting = vi.mocked(prisma.scheduledMeeting.findUnique);

const get = () =>
  loader({ request: new Request("http://os.test/api/scheduled-meetings/m1/notes"), params: { id: "m1" } } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "org-1" } } as never);
  vi.mocked(isCore).mockResolvedValue(false);
  findMeeting.mockResolvedValue({ organizerId: "org-1", status: "Confirmed" } as never);
  vi.mocked(meetingNotesPlace).mockResolvedValue({
    count: 6,
    notebookId: "nb1",
    notebookTitle: "Sync",
    folderPath: "General › Meetings",
    path: "General › Meetings › Sync",
  });
});

describe("GET /api/scheduled-meetings/:id/notes", () => {
  it("gives the organizer the page count and where the pages are filed", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ notes: { count: 6, path: "General › Meetings" } });
    expect(meetingNotesPlace).toHaveBeenCalledWith("m1", "org-1", expect.any(Request));
  });

  it("is null for a meeting without notes", async () => {
    vi.mocked(meetingNotesPlace).mockResolvedValue(null);
    expect(await (await get()).json()).toEqual({ notes: null });
  });

  it("is open to Core", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core-1" } } as never);
    vi.mocked(isCore).mockResolvedValue(true);
    expect((await get()).status).toBe(200);
  });

  it("refuses anyone who could not cancel the meeting", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u2" } } as never);
    expect((await get()).status).toBe(403);
    expect(meetingNotesPlace).not.toHaveBeenCalled();
  });

  it("404s a meeting that is cancelled or missing", async () => {
    findMeeting.mockResolvedValue({ organizerId: "org-1", status: "Cancelled" } as never);
    expect((await get()).status).toBe(404);
    findMeeting.mockResolvedValue(null as never);
    expect((await get()).status).toBe(404);
  });
});
