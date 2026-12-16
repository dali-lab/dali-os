import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  hasLabMemberRecord: vi.fn(async () => true),
  requireCore: vi.fn(),
  requireCoreOrDomainLead: vi.fn(),
  requireLabMemberSession: vi.fn(),
  forbidden: vi.fn((_req: Request) =>
    Response.json({ error: "Forbidden" }, { status: 403 }),
  ),
  unauthorized: vi.fn((_req: Request) =>
    Response.json({ error: "Unauthorized" }, { status: 401 }),
  ),
  redirectToPortalUnlessLabMember: vi.fn(async () => null),
}));
vi.mock("~/lib/roles");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { hasLabMemberRecord, requireAuth, requireCoreOrDomainLead } from "~/lib/auth";
import { isCore, isDomainLead } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { emit, emitMany } from "~/lib/events/emit.server";
import { action } from "~/hiring/routes/api.delibs.$id";

const USER_ID = "user-hl";
const MEMBER_ID = "member-hl";
const SESSION_ID = "session-1";

const mockTx: any = {
  decision: { create: vi.fn() },
  delibsSession: { update: vi.fn() },
};

const mockPrisma = prisma as unknown as {
  dALIMember: { findUnique: ReturnType<typeof vi.fn> };
  delibsSession: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();

  mockTx.decision.create = vi.fn().mockResolvedValue({ id: "dec-new" });
  mockTx.delibsSession.update = vi.fn().mockResolvedValue({});

  (mockPrisma as any).dALIMember = { findUnique: vi.fn() };
  (mockPrisma as any).delibsSession = { findUnique: vi.fn(), update: vi.fn() };
  (mockPrisma as any).$transaction = vi.fn(async (cb: any) => cb(mockTx));

  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: USER_ID } } as any);
  vi.mocked(requireCoreOrDomainLead).mockResolvedValue({
    ok: true,
    auth: {
      ok: true,
      user: { sub: USER_ID, email: "u@x.com", type: "member" },
      sessionId: "sid",
    },
  } as any);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isDomainLead).mockResolvedValue(false);
  mockPrisma.dALIMember.findUnique.mockResolvedValue({ id: MEMBER_ID, userId: USER_ID });
});

function makeCloseRequest() {
  return new Request(`http://localhost/api/delibs/${SESSION_ID}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ intent: "close" }),
  });
}

describe("POST /api/hiring/delibs/:id (intent=close)", () => {
  it("creates Draft decisions and assigns waitlist ranks starting at 1 even when Accepts precede them", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({
      id: SESSION_ID,
      roundId: "final",
      applicationCycle: { timeline: null },
      columnOrder: {
        Accept: ["da-accept-1"],
        Waitlist: ["da-wait-1", "da-wait-2"],
        Reject: [],
      },
    });

    const res = await action({
      request: makeCloseRequest(),
      params: { id: SESSION_ID },
      context: {},
    } as any);

    expect(res.status).toBe(200);
    expect(mockTx.decision.create).toHaveBeenCalledTimes(3);

    const calls = mockTx.decision.create.mock.calls.map((c: any[]) => c[0].data);
    const accept = calls.find((d: any) => d.domainApplicationId === "da-accept-1");
    const wait1 = calls.find((d: any) => d.domainApplicationId === "da-wait-1");
    const wait2 = calls.find((d: any) => d.domainApplicationId === "da-wait-2");

    expect(accept).toMatchObject({ type: "Accepted", stage: "Draft", waitlistRank: null });
    expect(wait1).toMatchObject({ type: "Waitlisted", stage: "Draft", waitlistRank: 1 });
    expect(wait2).toMatchObject({ type: "Waitlisted", stage: "Draft", waitlistRank: 2 });

    expect(mockTx.delibsSession.update).toHaveBeenCalledWith({
      where: { id: SESSION_ID },
      data: { status: "Closed" },
    });
  });

  it("gives cards left in No Decision on the final round no draft, and keeps moved cards", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({
      id: SESSION_ID,
      roundId: "final",
      applicationCycle: { timeline: null },
      columnOrder: { "No Decision": ["da-idle"], Accept: ["da-accept-1"], Reject: ["da-reject-1"] },
    });

    const res = await action({ request: makeCloseRequest(), params: { id: SESSION_ID }, context: {} } as any);

    expect(res.status).toBe(200);
    const calls = mockTx.decision.create.mock.calls.map((c: any[]) => c[0].data);
    expect(calls.map((d: any) => d.domainApplicationId).sort()).toEqual(["da-accept-1", "da-reject-1"]);
  });

  it("sets waitlistRank to null on Accept and Reject decisions", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({
      id: SESSION_ID,
      roundId: "final",
      applicationCycle: { timeline: null },
      columnOrder: {
        Accept: ["da-accept-1", "da-accept-2"],
        Waitlist: [],
        Reject: ["da-reject-1"],
      },
    });

    const res = await action({
      request: makeCloseRequest(),
      params: { id: SESSION_ID },
      context: {},
    } as any);

    expect(res.status).toBe(200);
    const calls = mockTx.decision.create.mock.calls.map((c: any[]) => c[0].data);
    expect(calls).toHaveLength(3);
    for (const data of calls) {
      if (data.type === "Accepted" || data.type === "Rejected") {
        expect(data.waitlistRank).toBeNull();
      }
    }
  });

  it("creates Draft decisions for first-round boards with no waitlistRank", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({
      id: SESSION_ID,
      roundId: "first",
      applicationCycle: { timeline: null },
      columnOrder: {
        Interview: ["da-int-1", "da-int-2"],
        Reject: ["da-rej-1"],
      },
    });

    const res = await action({
      request: makeCloseRequest(),
      params: { id: SESSION_ID },
      context: {},
    } as any);

    expect(res.status).toBe(200);
    const calls = mockTx.decision.create.mock.calls.map((c: any[]) => c[0].data);
    expect(calls).toHaveLength(3);

    const types = calls.map((d: any) => d.type).sort();
    expect(types).toEqual(["InvitedToInterview", "InvitedToInterview", "Rejected"]);
    for (const data of calls) {
      expect(data.stage).toBe("Draft");
      expect(data.waitlistRank).toBeNull();
    }
    expect(calls.map((d: any) => [d.type, d.interviewRoundId])).toEqual([
      ["InvitedToInterview", "interviews"],
      ["InvitedToInterview", "interviews"],
      ["Rejected", null],
    ]);
  });

  it("invites a later round's Interview column to that Interviews round", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({
      id: SESSION_ID,
      roundId: "r3",
      applicationCycle: {
        timeline: [
          { kind: "phase", key: "setup", weeks: [1, 5] },
          { kind: "phase", key: "review", weeks: [6, 6] },
          { kind: "delib", id: "first", label: "First delib", weeks: [6, 6] },
          { kind: "phase", key: "interviews", weeks: [7, 7] },
          { kind: "delib", id: "r3", label: "Delib 3", weeks: [8, 8] },
          { kind: "phase", key: "interviews", id: "iv2", label: "Interviews 2", weeks: [9, 9] },
          { kind: "delib", id: "final", label: "Final delib", weeks: [10, 10] },
          { kind: "phase", key: "decisions", weeks: [11, 11] },
        ],
      },
      columnOrder: { Interview: ["da-int-1"], Reject: [] },
    });

    await action({ request: makeCloseRequest(), params: { id: SESSION_ID }, context: {} } as any);

    const calls = mockTx.decision.create.mock.calls.map((c: any[]) => c[0].data);
    expect(calls).toEqual([expect.objectContaining({ type: "InvitedToInterview", interviewRoundId: "iv2" })]);
  });

  it("emits the close with the session, domain, round and decision count", async () => {
    mockPrisma.delibsSession.findUnique.mockResolvedValue({
      id: SESSION_ID,
      applicationCycleId: "cycle-1",
      domainId: "domain-1",
      roundId: "final",
      applicationCycle: { timeline: null },
      columnOrder: { Accept: ["da-1"], Waitlist: ["da-2"], Reject: ["da-3"] },
    });

    await action({ request: makeCloseRequest(), params: { id: SESSION_ID }, context: {} } as any);

    expect(emit).toHaveBeenCalledExactlyOnceWith(mockTx, {
      type: "hiring.delibs.closed",
      entityId: SESSION_ID,
      actor: { kind: "member", userId: USER_ID },
      data: { cycleId: "cycle-1", domainId: "domain-1", roundId: "final", decisionsCreated: 3 },
      request: expect.any(Request),
    });
    expect(emitMany).toHaveBeenCalledOnce();
    expect(vi.mocked(emitMany).mock.calls[0]![1]).toHaveLength(3);
  });

  it("logs nothing when the caller is not a DALI member", async () => {
    vi.mocked(hasLabMemberRecord).mockResolvedValueOnce(false);
    mockPrisma.delibsSession.findUnique.mockResolvedValue({ id: SESSION_ID, applicationCycleId: "cycle-1" });

    const res = await action({ request: makeCloseRequest(), params: { id: SESSION_ID }, context: {} } as any);

    expect(res.status).toBe(403);
    expect(emit).not.toHaveBeenCalled();
  });
});

beforeEach(async () => {
  const roles = await import("~/lib/roles");
  vi.mocked(roles.isCycleAdmin).mockImplementation(async (userId) => !!(await roles.isCore(userId)));
});
