import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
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
vi.mock("~/lib/cors", () => ({
  handlePreflight: () => null,
  withCors: (_req: Request, res: Response) => res,
}));
vi.mock("~/lib/roles");

import { prisma } from "~/lib/db.server";
import { requireAuth, requireCoreOrDomainLead } from "~/lib/auth";
import { isCore, isDomainLead } from "~/lib/roles";
import { emitMany } from "~/lib/events/emit.server";
import { action } from "~/hiring/routes/api.cycles.$cycleId.reviewers.$reviewerId";

const mockPrisma = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>;
  applicationReview: { deleteMany: ReturnType<typeof vi.fn> };
  cycleReviewer: { findMany: ReturnType<typeof vi.fn>; deleteMany: ReturnType<typeof vi.fn> };
};

const USER_ID = "user-1";
const CYCLE_ID = "cycle-1";
const REVIEWER_ID = "reviewer-1";

function makeRequest() {
  return new Request(`http://localhost/api/cycles/${CYCLE_ID}/reviewers/${REVIEWER_ID}`, {
    method: "DELETE",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).applicationReview = {
    findMany: vi.fn().mockResolvedValue([]),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  };
  (mockPrisma as any).cycleReviewer = {
    findMany: vi.fn().mockResolvedValue([{ id: "reviewer-1", userId: "reviewer-user", domainId: "domain-1" }]),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  (mockPrisma as any).$transaction = vi.fn(async (cb: any) => cb(mockPrisma));
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "u@x.com", type: "user" },
  } as any);
  vi.mocked(requireCoreOrDomainLead).mockResolvedValue({
    ok: true,
    auth: {
      ok: true,
      user: { sub: USER_ID, email: "u@x.com", type: "user" },
      sessionId: "sid",
    },
  } as any);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isDomainLead).mockResolvedValue(false);
});

describe("DELETE /api/hiring/cycles/:cycleId/reviewers/:reviewerId", () => {
  it("returns 403 when caller is not a hiring or domain lead", async () => {
    vi.mocked(isCore).mockResolvedValueOnce(false);
    vi.mocked(isDomainLead).mockResolvedValueOnce(false);
    vi.mocked(requireCoreOrDomainLead).mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    });
    const res = await action({
      request: makeRequest(),
      params: { cycleId: CYCLE_ID, reviewerId: REVIEWER_ID },
      context: {},
    } as any);
    expect(res.status).toBe(403);
    expect(mockPrisma.cycleReviewer.deleteMany).not.toHaveBeenCalled();
  });

  it("removes a reviewer with no reviews", async () => {
    const res = await action({
      request: makeRequest(),
      params: { cycleId: CYCLE_ID, reviewerId: REVIEWER_ID },
      context: {},
    } as any);
    expect(res.status).toBe(200);
    expect(mockPrisma.applicationReview.deleteMany).toHaveBeenCalledWith({
      where: { cycleReviewerId: { in: [REVIEWER_ID] } },
    });
    expect(mockPrisma.cycleReviewer.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [REVIEWER_ID] } } });
  });

  it("cascades existing reviews and removes the reviewer", async () => {
    (mockPrisma as any).applicationReview.findMany.mockResolvedValueOnce(
      Array.from({ length: 4 }, () => ({ cycleReviewerId: REVIEWER_ID })),
    );
    const res = await action({
      request: makeRequest(),
      params: { cycleId: CYCLE_ID, reviewerId: REVIEWER_ID },
      context: {},
    } as any);
    expect(res.status).toBe(200);
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockPrisma.applicationReview.deleteMany).toHaveBeenCalledWith({
      where: { cycleReviewerId: { in: [REVIEWER_ID] } },
    });
    const appReviewOrder = mockPrisma.applicationReview.deleteMany.mock.invocationCallOrder[0];
    const cycleReviewerOrder = mockPrisma.cycleReviewer.deleteMany.mock.invocationCallOrder[0];
    expect(appReviewOrder).toBeLessThan(cycleReviewerOrder);
    expect(vi.mocked(emitMany).mock.calls[0]![1]).toEqual([
      {
        type: "hiring.cycle.reviewer.removed",
        entityId: REVIEWER_ID,
        actor: { kind: "member", userId: USER_ID },
        data: { cycleId: CYCLE_ID, userId: "reviewer-user", domainId: "domain-1", deletedReviews: 4, source: "manual" },
        request: expect.any(Request),
      },
    ]);
  });

  it("returns 404 when the reviewer row is missing", async () => {
    mockPrisma.cycleReviewer.findMany.mockResolvedValueOnce([]);
    const res = await action({
      request: makeRequest(),
      params: { cycleId: CYCLE_ID, reviewerId: REVIEWER_ID },
      context: {},
    } as any);
    expect(res.status).toBe(404);
    expect(emitMany).not.toHaveBeenCalled();
  });
});
