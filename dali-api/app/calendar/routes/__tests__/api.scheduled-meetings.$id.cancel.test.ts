import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  forbidden: () => new Response("forbidden", { status: 403 }),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
const findMeeting = vi.hoisted(() => vi.fn());
vi.mock("~/lib/db.server", () => ({ prisma: { scheduledMeeting: { findUnique: findMeeting } } }));
vi.mock("~/calendar/lib/tracked-cancel.server", () => ({ cancelsInGoogle: vi.fn() }));
vi.mock("~/calendar/lib/scheduled-meeting.server", () => ({ cancelScheduledMeeting: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { cancelsInGoogle } from "~/calendar/lib/tracked-cancel.server";
import { cancelScheduledMeeting } from "~/calendar/lib/scheduled-meeting.server";
import { action } from "../api.scheduled-meetings.$id.cancel";

function post(body?: unknown, method = "POST") {
  return action({
    request: new Request("http://os.test/api/scheduled-meetings/m1/cancel", {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    }),
    params: { id: "m1" },
  } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "org-1" } } as never);
  vi.mocked(cancelScheduledMeeting).mockResolvedValue({ ok: true, alreadyCancelled: false });
  findMeeting.mockResolvedValue({ id: "m1", externalEventId: "evt1", googleEventOrigin: "Tracked" });
  vi.mocked(cancelsInGoogle).mockResolvedValue(false);
});

describe("POST /api/scheduled-meetings/:id/cancel", () => {
  it("cancels the whole meeting when no body is sent, as it always has", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(cancelScheduledMeeting).toHaveBeenCalledWith("m1", "org-1", { allowCore: true });
  });

  it("cancels one occurrence when asked", async () => {
    await post({ scope: "this", occurrenceStart: "2026-01-12T15:00:00.000Z" });
    expect(cancelScheduledMeeting).toHaveBeenCalledWith("m1", "org-1", {
      allowCore: true,
      scope: "this",
      occurrenceStart: "2026-01-12T15:00:00.000Z",
    });
  });

  it("passes the following scope through", async () => {
    await post({ scope: "following", occurrenceStart: "2026-01-12T15:00:00.000Z" });
    expect(cancelScheduledMeeting).toHaveBeenCalledWith(
      "m1",
      "org-1",
      expect.objectContaining({ scope: "following" }),
    );
  });

  it("rejects a scope it does not know", async () => {
    const res = await post({ scope: "everything" });
    expect(res.status).toBe(400);
    expect(cancelScheduledMeeting).not.toHaveBeenCalled();
  });

  it("rejects an occurrence start that is not a date", async () => {
    const res = await post({ scope: "this", occurrenceStart: "tuesday" });
    expect(res.status).toBe(400);
    expect(cancelScheduledMeeting).not.toHaveBeenCalled();
  });

  it("reports what the cancel refused", async () => {
    vi.mocked(cancelScheduledMeeting).mockResolvedValue({ ok: false, error: "Only the organizer can cancel", status: 403 });
    const res = await post({ scope: "this" });
    expect(res.status).toBe(403);
  });

  it("refuses other methods", async () => {
    expect((await post(undefined, "PUT")).status).toBe(405);
  });

  it("writes a tracked meeting's cancel to Google when the viewer can edit it there, naming the instance", async () => {
    vi.mocked(cancelsInGoogle).mockResolvedValue(true);
    await post({ scope: "this", occurrenceStart: "2026-01-12T15:00:00.000Z" });
    expect(cancelsInGoogle).toHaveBeenCalledWith(expect.anything(), "org-1", false);
    expect(cancelScheduledMeeting).toHaveBeenCalledWith("m1", "org-1", {
      allowCore: true,
      scope: "this",
      occurrenceStart: "2026-01-12T15:00:00.000Z",
      inGoogle: true,
      occurrenceEventId: "evt1_20260112T150000Z",
    });
  });

  it("stops tracking instead when the request says so", async () => {
    await post({ stopTracking: true });
    expect(cancelsInGoogle).toHaveBeenCalledWith(expect.anything(), "org-1", true);
    expect(cancelScheduledMeeting).toHaveBeenCalledWith("m1", "org-1", { allowCore: true });
  });
});
