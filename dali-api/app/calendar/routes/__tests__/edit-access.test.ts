import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/db.server", () => ({ prisma: { scheduledMeeting: { findUnique: vi.fn() } } }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(async () => false) }));
vi.mock("~/lib/cors", () => ({
  withCors: vi.fn((_req: Request, res: Response) => res),
  handlePreflight: vi.fn(() => null),
}));
vi.mock("~/calendar/lib/tracked-edit.server", () => ({ trackedEditAccess: vi.fn() }));

import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import { loader } from "~/calendar/routes/api.scheduled-meetings.$id.edit-access";

const findMeeting = prisma.scheduledMeeting.findUnique as unknown as ReturnType<typeof vi.fn>;

const row = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  organizerId: "org1",
  status: "Confirmed",
  externalEventId: "gcal-1",
  googleEventOrigin: "Tracked",
  ...over,
});

const load = () => loader({ request: new Request("http://localhost/x"), params: { id: "m1" } } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "org1", type: "member" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  findMeeting.mockResolvedValue(row());
});

describe("edit-access", () => {
  it("says editable when the access check allows it", async () => {
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: true, linkId: "l", calendarId: "primary", stored: false });

    const res = await load();

    expect(await res.json()).toEqual({ editable: true, message: "" });
    expect(trackedEditAccess).toHaveBeenCalledWith("m1", "org1");
  });

  it("carries the blocked copy when the viewer can't edit in Google", async () => {
    vi.mocked(trackedEditAccess).mockResolvedValue({
      editable: false,
      message: "Time, title and guests come from another Google Calendar.",
    });

    expect(await (await load()).json()).toEqual({
      editable: false,
      message: "Time, title and guests come from another Google Calendar.",
    });
  });

  it("is editable without asking Google for a meeting DALI created", async () => {
    findMeeting.mockResolvedValue(row({ googleEventOrigin: "Created" }));

    expect(await (await load()).json()).toEqual({ editable: true, message: "" });
    expect(trackedEditAccess).not.toHaveBeenCalled();
  });

  it("is forbidden for someone who is neither the organizer nor Core", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "other", type: "member" } } as never);

    expect((await load()).status).toBe(403);
    expect(trackedEditAccess).not.toHaveBeenCalled();
  });

  it("lets Core ask", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "other", type: "member" } } as never);
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(trackedEditAccess).mockResolvedValue({ editable: false, message: "x" });

    expect((await load()).status).toBe(200);
  });

  it("is forbidden for a non-member", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);

    expect((await load()).status).toBe(403);
  });

  it("404s a missing or cancelled meeting", async () => {
    findMeeting.mockResolvedValue(null);
    expect((await load()).status).toBe(404);
    findMeeting.mockResolvedValue(row({ status: "Cancelled" }));
    expect((await load()).status).toBe(404);
  });
});
