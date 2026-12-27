// Moving an applicant to a stage without a delib goes through this endpoint:
// it writes the same Draft decision a closed board would, and only the cycle's
// hiring lead or the application's own domain lead may write it.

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
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/confidentiality", () => ({
  requireApiSignedOrForbidden: vi.fn().mockResolvedValue(null),
}));
vi.mock("~/hiring/lib/anonymization.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/anonymization.server")>()),
  domainApplicationBlindLabel: vi.fn(),
}));

import { domainApplicationBlindLabel } from "~/hiring/lib/anonymization.server";
import { prisma } from "~/lib/db.server";
import { hasLabMemberRecord, requireAuth } from "~/lib/auth";
import { getUserRoles, hasCycleAccess, isCoreCycle, isCycleAdmin, isDomainLeadForCycle, isLeadOfDomain } from "~/lib/roles";
import { emit, emitMany } from "~/lib/events/emit.server";
import { action, loader } from "~/hiring/routes/api.domain-applications.$id.decisions";

const mockPrisma = prisma as unknown as Record<string, any>;

const USER_ID = "user-1";
const DA_ID = "da-1";
const DOMAIN_ID = "domain-1";

function post(body: unknown) {
  return action({
    request: new Request(`http://localhost/api/hiring/domain-applications/${DA_ID}/decisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: { id: DA_ID },
    context: {},
  } as any) as Promise<Response>;
}

const TWO_ROUND_TIMELINE = [
  { kind: "phase", key: "setup", weeks: [1, 5] },
  { kind: "phase", key: "review", weeks: [6, 6] },
  { kind: "delib", id: "first", label: "First delib", weeks: [6, 6] },
  { kind: "phase", key: "interviews", weeks: [7, 7] },
  { kind: "delib", id: "r3", label: "Delib 3", weeks: [8, 8] },
  { kind: "phase", key: "interviews", id: "iv2", label: "Interviews 2", weeks: [9, 9] },
  { kind: "delib", id: "final", label: "Final delib", weeks: [10, 10] },
  { kind: "phase", key: "decisions", weeks: [11, 11] },
];

const draftMove = { type: "InvitedToInterview", stage: "Draft", notes: "Moved without delibs." };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "lead@x.com", type: "user" },
  } as any);
  vi.mocked(isCycleAdmin).mockResolvedValue(false);
  vi.mocked(isDomainLeadForCycle).mockResolvedValue(false);
  vi.mocked(isLeadOfDomain).mockResolvedValue(false);
  mockPrisma.domainApplication = {
    findUnique: vi.fn().mockResolvedValue({
      domainId: DOMAIN_ID,
      application: { applicationCycleId: "c1", applicationCycle: { timeline: TWO_ROUND_TIMELINE } },
      interviews: [],
      decisions: [],
    }),
  };
  mockPrisma.dALIMember = { findUnique: vi.fn().mockResolvedValue({ id: "m1", userId: USER_ID }) };
  mockPrisma.domainLeadAssignment = { findFirst: vi.fn().mockResolvedValue(null) };
  mockPrisma.decision = {
    create: vi.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: "dec-1", ...data })),
  };
  mockPrisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
});

describe("POST /api/hiring/domain-applications/:id/decisions", () => {
  it.each([["Accepted", /acceptance was already released/], ["Rejected", /rejection was already released/]])(
    "refuses to move an applicant once %s is released",
    async (type, message) => {
      vi.mocked(isCycleAdmin).mockResolvedValue(true);
      mockPrisma.domainApplication.findUnique.mockResolvedValue({
        domainId: DOMAIN_ID,
        application: { applicationCycleId: "c1", applicationCycle: { timeline: TWO_ROUND_TIMELINE } },
        interviews: [],
        decisions: [{ type, interviewRoundId: null }],
      });
      const res = await post(draftMove);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(message);
      expect(mockPrisma.decision.create).not.toHaveBeenCalled();
    },
  );

  it("lets the application's own domain lead record a draft decision", async () => {
    vi.mocked(isDomainLeadForCycle).mockResolvedValue(true);
    vi.mocked(isLeadOfDomain).mockResolvedValue(true);

    const res = await post(draftMove);

    expect(res.status).toBe(201);
    expect(mockPrisma.decision.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.decision.create.mock.calls[0][0].data).toMatchObject({
      domainApplicationId: DA_ID,
      type: "InvitedToInterview",
      stage: "Draft",
      madeById: USER_ID,
      notes: "Moved without delibs.",
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.decision.created",
      entityId: "dec-1",
      actor: { kind: "member", userId: USER_ID },
      data: { cycleId: "c1", domainApplicationId: DA_ID, decisionType: "InvitedToInterview", stage: "Draft", waitlistRank: undefined },
      request: expect.any(Request),
    });
    // A move is a draft: nothing is finalized or released here.
    expect(isLeadOfDomain).toHaveBeenCalledWith(USER_ID, DOMAIN_ID);
  });

  it("puts a hand-made invite in the first Interviews round when none is done", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(true);
    await post(draftMove);
    expect(mockPrisma.decision.create.mock.calls[0][0].data.interviewRoundId).toBe("interviews");
  });

  it("puts a hand-made invite in the next round once the applicant interviewed", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(true);
    mockPrisma.domainApplication.findUnique.mockResolvedValue({
      domainId: DOMAIN_ID,
      application: { applicationCycleId: "c1", applicationCycle: { timeline: TWO_ROUND_TIMELINE } },
      interviews: [{ interviewRoundId: "interviews" }],
      decisions: [{ interviewRoundId: "interviews" }],
    });
    await post(draftMove);
    expect(mockPrisma.decision.create.mock.calls[0][0].data.interviewRoundId).toBe("iv2");
  });

  it("leaves the round off decisions that aren't invites", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(true);
    await post({ type: "Rejected", stage: "Draft" });
    expect(mockPrisma.decision.create.mock.calls[0][0].data.interviewRoundId).toBeNull();
  });

  it("emits nothing when the decision write throws", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(true);
    mockPrisma.decision.create.mockRejectedValue(new Error("boom"));
    await expect(post(draftMove)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("lets the hiring lead record one without a domain assignment", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(true);
    const res = await post(draftMove);
    expect(res.status).toBe(201);
  });

  it("refuses a domain lead of some other domain", async () => {
    vi.mocked(isDomainLeadForCycle).mockResolvedValue(true);
    vi.mocked(isLeadOfDomain).mockResolvedValue(false);

    const res = await post(draftMove);

    expect(res.status).toBe(403);
    expect(mockPrisma.decision.create).not.toHaveBeenCalled();
  });

  it("refuses someone who isn't a lab member", async () => {
    vi.mocked(hasLabMemberRecord).mockResolvedValueOnce(false);
    const res = await post(draftMove);
    expect(res.status).toBe(403);
    expect(mockPrisma.decision.create).not.toHaveBeenCalled();
  });

  it("refuses someone who leads nothing", async () => {
    const res = await post(draftMove);
    expect(res.status).toBe(403);
    expect(mockPrisma.decision.create).not.toHaveBeenCalled();
  });

  it.each([true, false])("rejects creating a Released decision directly (hiring lead: %s)", async (lead) => {
    vi.mocked(isCycleAdmin).mockResolvedValue(lead);

    const res = await post({ type: "Accepted", stage: "Released" });

    expect(res.status).toBe(400);
    expect(mockPrisma.decision.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("GET /api/hiring/domain-applications/:id/decisions", () => {
  const read = () =>
    loader({ request: new Request(`http://localhost/api/hiring/domain-applications/${DA_ID}/decisions`), params: { id: DA_ID }, context: {} } as any) as Promise<Response>;

  beforeEach(() => {
    mockPrisma.domainApplication.findUnique = vi.fn().mockResolvedValue({ domainId: DOMAIN_ID, application: { applicationCycleId: "c1", userId: "applicant" } });
    mockPrisma.cycleReviewer = { findFirst: vi.fn().mockResolvedValue({ id: "cr-1" }) };
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(isCoreCycle).mockResolvedValue(false);
    vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: false, isCore: false, isDomainLead: false } as any);
    vi.mocked(domainApplicationBlindLabel).mockResolvedValue(null);
    mockPrisma.decision.findMany = vi.fn().mockResolvedValue([
      { id: "draft", stage: "Draft" },
      { id: "final", stage: "Final" },
      { id: "sent", stage: "Released" },
    ]);
  });

  it("refuses a reviewer of another domain", async () => {
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    expect((await read()).status).toBe(403);
    expect(mockPrisma.cycleReviewer.findFirst.mock.calls[0][0].where).toEqual({ userId: USER_ID, applicationCycleId: "c1", domainId: DOMAIN_ID });
  });

  it("refuses someone outside the cycle", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    expect((await read()).status).toBe(403);
  });

  const seen = async () => (await (await read()).json()).map((d: { id: string }) => d.id);

  it("gives the domain's reviewer only what was released", async () => {
    expect(await seen()).toEqual(["sent"]);
  });

  it("gives a lead everything", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: false, isCore: false, isDomainLead: true } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    expect(await seen()).toEqual(["draft", "final", "sent"]);
  });
});
