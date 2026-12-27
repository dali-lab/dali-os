import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/anonymization.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/anonymization.server")>()),
  domainApplicationBlindLabel: vi.fn(),
}));

import { domainApplicationBlindLabel } from "~/hiring/lib/anonymization.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getUserRoles, hasCycleAccess, isCore, isCoreCycle, isLeadOfDomain } from "~/lib/roles";
import { action, loader } from "~/hiring/routes/api.domain-applications.$id.reviews";

const mockPrisma = prisma as unknown as {
  domainApplication: { findUniqueOrThrow: ReturnType<typeof vi.fn> };
  applicationCycle: { findUniqueOrThrow: ReturnType<typeof vi.fn> };
  domainApplicationCycle: { findUnique: ReturnType<typeof vi.fn> };
  applicationReview: { create: ReturnType<typeof vi.fn> };
  domainLeadAssignment: { findFirst: ReturnType<typeof vi.fn> };
};

const USER_ID = "user-1";
const DA_ID = "da-1";
const CYCLE_ID = "cycle-1";
const DOMAIN_ID = "dom-1";
const OTHER_DOMAIN_ID = "dom-2";
const CYCLE_REVIEWER_ID = "cr-1";

function makeRequest(body: unknown = { cycleReviewerId: CYCLE_REVIEWER_ID }) {
  return new Request(`http://localhost/api/domain-applications/${DA_ID}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).domainApplication = {
    findUniqueOrThrow: vi.fn().mockResolvedValue({
      id: DA_ID,
      selected: true,
      application: { applicationCycleId: CYCLE_ID },
      domainId: DOMAIN_ID,
    }),
  };
  (mockPrisma as any).applicationCycle = {
    findUniqueOrThrow: vi.fn().mockResolvedValue({
      id: CYCLE_ID,
      generalRubricVersionId: "grv-1",
      hasChallenges: true,
    }),
  };
  (mockPrisma as any).domainApplicationCycle = {
    findUnique: vi.fn().mockResolvedValue({ rubricVersionId: "drv-1" }),
  };
  (mockPrisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
  (mockPrisma as any).applicationReview = {
    create: vi.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: "rev-1", ...data })),
  };
  (mockPrisma as any).domainLeadAssignment = {
    findFirst: vi.fn().mockResolvedValue(null),
  };
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "u@x.com", type: "user" },
  } as any);
  vi.mocked(isCore).mockResolvedValue(false);
});

describe("POST /api/hiring/domain-applications/:id/reviews", () => {
  it("returns 401 when the user is not authenticated", async () => {
    vi.mocked(requireAuth).mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    } as any);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);
    expect(res.status).toBe(401);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("returns 405 for non-POST methods", async () => {
    const req = new Request(`http://localhost/api/domain-applications/${DA_ID}/reviews`, {
      method: "DELETE",
    });
    const res = await action({
      request: req,
      params: { id: DA_ID },
      context: {},
    } as any);
    expect(res.status).toBe(405);
  });

  it("returns 400 when cycleReviewerId is missing", async () => {
    const res = await action({
      request: makeRequest({}),
      params: { id: DA_ID },
      context: {},
    } as any);
    expect(res.status).toBe(400);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("allows a hiring lead to assign a reviewer (201)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(201);
    expect(mockPrisma.applicationReview.create).toHaveBeenCalledWith({
      data: { domainApplicationId: DA_ID, cycleReviewerId: CYCLE_REVIEWER_ID },
    });
    expect(isLeadOfDomain).not.toHaveBeenCalled();
    expect(vi.mocked(emitMany).mock.calls[0]![1]).toEqual([
      {
        type: "hiring.review.assigned",
        entityId: "rev-1",
        actor: { kind: "member", userId: USER_ID },
        data: { cycleId: CYCLE_ID, domainApplicationId: DA_ID, cycleReviewerId: CYCLE_REVIEWER_ID, source: "manual" },
        request: expect.any(Request),
      },
    ]);
  });

  it("allows a domain lead for the matching domain (201)", async () => {
    vi.mocked(isLeadOfDomain).mockResolvedValue(true);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(201);
    expect(isLeadOfDomain).toHaveBeenCalledWith(USER_ID, DOMAIN_ID);
    expect(mockPrisma.applicationReview.create).toHaveBeenCalled();
  });

  it("rejects a domain lead on a Lab members cycle, even for their own domain (403)", async () => {
    vi.mocked(isLeadOfDomain).mockResolvedValue(true);
    vi.mocked(isCoreCycle).mockResolvedValue(true);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(403);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("rejects a Core member who is not the cycle's admin (403)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const roles = await import("~/lib/roles");
    vi.mocked(roles.isCycleAdmin).mockResolvedValue(false);
    vi.mocked(isCoreCycle).mockResolvedValue(true);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(403);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("rejects a domain lead for a different domain (403)", async () => {
    mockPrisma.domainApplication.findUniqueOrThrow.mockResolvedValueOnce({
      id: DA_ID,
      selected: true,
      application: { applicationCycleId: CYCLE_ID },
      domainId: OTHER_DOMAIN_ID,
    });
    vi.mocked(isLeadOfDomain).mockImplementation(async (_userId, domainId) => domainId === DOMAIN_ID);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(403);
    expect(isLeadOfDomain).toHaveBeenCalledWith(USER_ID, OTHER_DOMAIN_ID);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("rejects a non-lead, non-hiring-lead member (403)", async () => {
    mockPrisma.domainLeadAssignment.findFirst.mockResolvedValue(null);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(403);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("returns 409 when the domain application is deselected", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.domainApplication.findUniqueOrThrow.mockResolvedValueOnce({
      id: DA_ID,
      selected: false,
      application: { applicationCycleId: CYCLE_ID },
      domainId: DOMAIN_ID,
    });

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(409);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("returns 400 when the cycle has no general rubric set", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValueOnce({
      id: CYCLE_ID,
      generalRubricVersionId: null,
    });

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(400);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("returns 400 when the domain has no rubric set for this cycle", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValueOnce(null);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(400);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("skips the per-domain rubric check without challenges (201)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValueOnce({
      id: CYCLE_ID,
      generalRubricVersionId: "grv-1",
      hasChallenges: false,
    });
    // No per-domain rubric — would be a 400 on Standard, but allowed here.
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValueOnce(null);

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(201);
    expect(mockPrisma.domainApplicationCycle.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.applicationReview.create).toHaveBeenCalledWith({
      data: { domainApplicationId: DA_ID, cycleReviewerId: CYCLE_REVIEWER_ID },
    });
  });

  it("still requires the general rubric without challenges (400)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValueOnce({
      id: CYCLE_ID,
      generalRubricVersionId: null,
      hasChallenges: false,
    });

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(400);
    expect(mockPrisma.applicationReview.create).not.toHaveBeenCalled();
  });

  it("resolves the domain via DomainApplication.domainId on Fellowship (no challengeVersion)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    // Fellowship DAs link Domain directly — challengeVersion is null.
    mockPrisma.domainApplication.findUniqueOrThrow.mockResolvedValueOnce({
      id: DA_ID,
      selected: true,
      application: { applicationCycleId: CYCLE_ID },
      challengeVersion: null,
      domainId: DOMAIN_ID,
    });
    mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValueOnce({
      id: CYCLE_ID,
      generalRubricVersionId: "grv-1",
      hasChallenges: false,
    });

    const res = await action({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(201);
    expect(mockPrisma.applicationReview.create).toHaveBeenCalled();
  });
});

beforeEach(async () => {
  const roles = await import("~/lib/roles");
  vi.mocked(roles.isCycleAdmin).mockImplementation(async (userId) => !!(await roles.isCore(userId)));
  vi.mocked(roles.isCoreCycle).mockResolvedValue(false);
  vi.mocked(roles.isLeadOfDomain).mockResolvedValue(false);
});

const anyPrisma = prisma as unknown as Record<string, any>;

describe("GET /api/hiring/domain-applications/:id/reviews", () => {
  const read = () =>
    loader({ request: new Request(`http://localhost/api/hiring/domain-applications/${DA_ID}/reviews`), params: { id: DA_ID }, context: {} } as any) as Promise<Response>;

  beforeEach(() => {
    anyPrisma.domainApplication.findUnique = vi.fn().mockResolvedValue({ domainId: DOMAIN_ID, application: { applicationCycleId: "c1", userId: "applicant" } });
    anyPrisma.cycleReviewer = { findFirst: vi.fn().mockResolvedValue({ id: "cr-1" }) };
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(isCoreCycle).mockResolvedValue(false);
    vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: false, isCore: false, isDomainLead: false } as any);
    vi.mocked(domainApplicationBlindLabel).mockResolvedValue(null);
    anyPrisma.applicationReview.findMany = vi.fn().mockResolvedValue([]);
    anyPrisma.signingBinding = { findFirst: vi.fn().mockResolvedValue({ versionId: "v1" }) };
    anyPrisma.signingSignature = { findFirst: vi.fn().mockResolvedValue({ versionId: "v1" }) };
  });

  it("refuses a reviewer of another domain", async () => {
    anyPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    expect((await read()).status).toBe(403);
    expect(anyPrisma.cycleReviewer.findFirst.mock.calls[0][0].where).toEqual({ userId: USER_ID, applicationCycleId: "c1", domainId: DOMAIN_ID });
  });

  it("refuses someone outside the cycle", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    expect((await read()).status).toBe(403);
  });

  const where = () => anyPrisma.applicationReview.findMany.mock.calls[0][0].where;

  it("gives the domain's reviewer submitted reviews and their own", async () => {
    expect((await read()).status).toBe(200);
    expect(where()).toEqual({
      domainApplicationId: DA_ID,
      OR: [{ submittedAt: { not: null } }, { cycleReviewer: { userId: USER_ID } }],
    });
  });

  it("gives a lead everything", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: false, isCore: false, isDomainLead: true } as any);
    anyPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    expect((await read()).status).toBe(200);
    expect(where()).toEqual({ domainApplicationId: DA_ID });
  });
});
