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
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(async () => false) }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/calendar/lib/attendance-write.server", () => ({ setAttendanceStatus: vi.fn() }));
vi.mock("~/calendar/lib/meeting-roster.server", () => ({
  resolveMeetingOccurrence: vi.fn(async (_m: unknown, at: Date | null) => ({
    originalStart: at ?? new Date("2026-10-06T23:00:00Z"),
    start: at,
    end: at,
  })),
}));
vi.mock("~/calendar/lib/excuse-requests.server", async (orig) => ({
  ...(await orig<typeof import("~/calendar/lib/excuse-requests.server")>()),
  createExcuseRequest: vi.fn(),
  withdrawExcuseRequest: vi.fn(),
  decideExcuseRequest: vi.fn(),
  excuseRequestsFor: vi.fn(async () => ({ mine: null, pending: [] })),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import {
  createExcuseRequest,
  decideExcuseRequest,
  excuseRequestsFor,
  withdrawExcuseRequest,
  type ExcuseRequestView,
} from "~/calendar/lib/excuse-requests.server";
import { action, loader } from "../api.scheduled-meetings.$id.requests";
import { action as decide } from "../api.scheduled-meetings.$id.requests.$requestId.decision";

const START = "2026-10-06T23:00:00.000Z";
const view: ExcuseRequestView = {
  id: "r1",
  userId: "ava",
  name: "Ava Brooks",
  reason: "Exam",
  state: "Pending",
  occurrenceStart: START,
  createdAt: START,
};

const signIn = (sub: string) =>
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub } } as never);

const req = (url: string, body?: unknown) =>
  new Request(`http://os.test${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const callAction = (body: unknown) =>
  action({ request: req("/api/scheduled-meetings/m1/requests", body), params: { id: "m1" } } as never) as Promise<Response>;
const callDecide = (body: unknown) =>
  decide({
    request: req("/api/scheduled-meetings/m1/requests/r1/decision", body),
    params: { id: "m1", requestId: "r1" },
  } as never) as Promise<Response>;
const callLoader = (qs = "") =>
  loader({ request: req(`/api/scheduled-meetings/m1/requests${qs}`), params: { id: "m1" } } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  signIn("ava");
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(prisma.scheduledMeeting.findUnique).mockResolvedValue({
    id: "m1",
    organizerId: "org",
    participantUserIds: ["ava"],
  } as never);
});

describe("POST /api/scheduled-meetings/:id/requests", () => {
  it("creates a request for the signed-in member, never another user", async () => {
    vi.mocked(createExcuseRequest).mockResolvedValue({ kind: "ok", request: view });
    const res = await callAction({ intent: "create", occurrenceStart: START, reason: "Exam", userId: "someone-else" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, request: view });
    expect(createExcuseRequest).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: new Date(START),
      userId: "ava",
      reason: "Exam",
    });
  });

  it("passes refusals through with their status", async () => {
    vi.mocked(createExcuseRequest).mockResolvedValue({ kind: "invalid", error: "This meeting has already started." });
    const res = await callAction({ intent: "create", reason: "Exam" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "This meeting has already started." });
  });

  it("withdraws by request id for the signed-in member", async () => {
    vi.mocked(withdrawExcuseRequest).mockResolvedValue({ kind: "ok", request: { ...view, state: "Withdrawn" } });
    const res = await callAction({ intent: "withdraw", requestId: "r1" });
    expect(res.status).toBe(200);
    expect(withdrawExcuseRequest).toHaveBeenCalledWith({ meetingId: "m1", requestId: "r1", userId: "ava" });
  });

  it("rejects a bad body", async () => {
    expect((await callAction({ intent: "create" })).status).toBe(400);
    expect((await callAction({ intent: "nope" })).status).toBe(400);
    expect(createExcuseRequest).not.toHaveBeenCalled();
  });

  it("rejects people outside the lab and signed-out callers", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValueOnce(false);
    expect((await callAction({ intent: "create", reason: "x" })).status).toBe(403);
    vi.mocked(requireAuth).mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await callAction({ intent: "create", reason: "x" })).status).toBe(401);
    expect(createExcuseRequest).not.toHaveBeenCalled();
  });
});

describe("GET /api/scheduled-meetings/:id/requests", () => {
  it("gives a guest their own request only", async () => {
    vi.mocked(excuseRequestsFor).mockResolvedValue({ mine: view, pending: [] });
    const res = await callLoader(`?occurrence=${START}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mine: view, pending: [], canDecide: false });
    expect(excuseRequestsFor).toHaveBeenCalledWith({
      meetingId: "m1",
      occurrenceStart: new Date(START),
      viewerId: "ava",
      canDecide: false,
    });
  });

  it("lets the organizer and Core decide", async () => {
    signIn("org");
    await callLoader();
    expect(vi.mocked(excuseRequestsFor).mock.calls[0]![0].canDecide).toBe(true);
    signIn("core-1");
    vi.mocked(isCore).mockResolvedValue(true);
    await callLoader();
    expect(vi.mocked(excuseRequestsFor).mock.calls[1]![0].canDecide).toBe(true);
  });

  it("refuses people who aren't on the meeting", async () => {
    signIn("stranger");
    expect((await callLoader()).status).toBe(403);
    expect(excuseRequestsFor).not.toHaveBeenCalled();
  });

  it("404s an unknown meeting", async () => {
    vi.mocked(prisma.scheduledMeeting.findUnique).mockResolvedValueOnce(null);
    expect((await callLoader()).status).toBe(404);
  });
});

describe("POST /api/scheduled-meetings/:id/requests/:requestId/decision", () => {
  it("decides as the signed-in member with their Core status", async () => {
    signIn("org");
    vi.mocked(decideExcuseRequest).mockResolvedValue({ kind: "ok", request: { ...view, state: "Approved" } });
    const res = await callDecide({ decision: "approve" });
    expect(res.status).toBe(200);
    expect(decideExcuseRequest).toHaveBeenCalledWith({
      meetingId: "m1",
      requestId: "r1",
      decision: "approve",
      actorId: "org",
      actorIsCoreOrAdmin: false,
    });
  });

  it("returns 403 with the deadline once the change window has closed", async () => {
    const endsAt = new Date("2026-10-14T00:00:00Z");
    vi.mocked(decideExcuseRequest).mockResolvedValue({ kind: "window_closed", endsAt });
    const res = await callDecide({ decision: "decline" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "change_window_closed", endsAt: endsAt.toISOString() });
  });

  it("returns 403 for someone who can't decide and 409 for a decided request", async () => {
    vi.mocked(decideExcuseRequest).mockResolvedValueOnce({ kind: "forbidden", error: "Only the organizer or Core can decide this." });
    expect((await callDecide({ decision: "approve" })).status).toBe(403);
    vi.mocked(decideExcuseRequest).mockResolvedValueOnce({ kind: "already_decided", state: "Withdrawn" });
    expect((await callDecide({ decision: "approve" })).status).toBe(409);
  });

  it("rejects an unknown decision", async () => {
    expect((await callDecide({ decision: "maybe" })).status).toBe(400);
    expect(decideExcuseRequest).not.toHaveBeenCalled();
  });
});
