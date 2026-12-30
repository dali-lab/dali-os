import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/reviews.server", () => ({ createReviews: vi.fn().mockResolvedValue([]) }));
vi.mock("~/hiring/lib/confidentiality", () => ({
  requireApiSignedOrForbidden: vi.fn().mockResolvedValue(null),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore, isDomainLead } from "~/lib/roles";
import { createReviews } from "~/hiring/lib/reviews.server";
import { action } from "~/hiring/routes/api.cycles.$cycleId.domains.$domainId.auto-assign";

const USER_ID = "user-hl";
const CYCLE_ID = "cycle-1";
const DOMAIN_ID = "domain-1";

const mockPrisma = prisma as unknown as Record<string, any>;

beforeEach(() => {
  vi.clearAllMocks();

  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "lead@x.com", type: "user" },
  } as any);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isDomainLead).mockResolvedValue(false);

  mockPrisma.applicationCycle = {
    findUniqueOrThrow: vi.fn().mockResolvedValue({
      id: CYCLE_ID,
      generalRubricVersionId: "rubric-general",
      applicants: "Students",
    }),
  };
  mockPrisma.domainApplicationCycle = {
    findUnique: vi.fn().mockResolvedValue({
      reviewersPerApplication: 2,
      rubricVersionId: "rubric-domain",
    }),
  };
  mockPrisma.cycleReviewer = {
    findMany: vi.fn().mockResolvedValue([
      { id: "rev-1", reviews: [] },
      { id: "rev-2", reviews: [] },
    ]),
  };
  mockPrisma.domainApplication = { findMany: vi.fn().mockResolvedValue([]) };
});

function callAction() {
  return action({
    request: new Request(
      `http://localhost/api/cycles/${CYCLE_ID}/domains/${DOMAIN_ID}/auto-assign`,
      { method: "POST" },
    ),
    params: { cycleId: CYCLE_ID, domainId: DOMAIN_ID },
    context: {},
  } as any);
}

describe("auto-assign action — withdrawn applications are skipped", () => {
  it("queries DomainApplication with a NOT { Withdrawn } filter on the parent application", async () => {
    await callAction();

    expect(mockPrisma.domainApplication.findMany).toHaveBeenCalledTimes(1);
    const where = mockPrisma.domainApplication.findMany.mock.calls[0][0].where;

    // Submitted requirement is still there...
    expect(where.application.statusUpdates).toEqual({
      some: { newStatus: "Submitted" },
    });
    // ...and the new "not Withdrawn" guard is too.
    expect(where.application.NOT).toEqual({
      statusUpdates: { some: { newStatus: "Withdrawn" } },
    });
  });

  it("excludes DomainApplications that were never themselves submitted", async () => {
    await callAction();

    const where = mockPrisma.domainApplication.findMany.mock.calls[0][0].where;
    expect(where.submittedAt).toEqual({ not: null });
  });

  it("does not create reviews when there are no qualifying applications", async () => {
    mockPrisma.domainApplication.findMany.mockResolvedValue([]);

    const res = await callAction();

    expect(vi.mocked(createReviews).mock.calls[0][0].rows).toEqual([]);
    const body = await (res as Response).json();
    expect(body).toEqual({ assigned: 0 });
  });
});

describe("auto-assign action without challenges", () => {
  it("skips the per-domain rubric requirement without challenges", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValueOnce({
      id: CYCLE_ID,
      generalRubricVersionId: "rubric-general",
      hasChallenges: false,
    });
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValueOnce({
      reviewersPerApplication: 2,
      rubricVersionId: null,
    });

    const res = await callAction();

    // Doesn't bail out at the per-domain rubric check.
    expect((res as Response).status).toBe(200);
    expect(mockPrisma.domainApplication.findMany).toHaveBeenCalledTimes(1);
  });

  it("still requires the cycle-level general rubric without challenges", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValueOnce({
      id: CYCLE_ID,
      generalRubricVersionId: null,
      hasChallenges: false,
    });

    const res = await callAction();
    expect((res as Response).status).toBe(400);
    expect(mockPrisma.domainApplication.findMany).not.toHaveBeenCalled();
  });

  it("filters DomainApplications by direct domainId (works with no challengeVersion)", async () => {
    await callAction();

    const where = mockPrisma.domainApplication.findMany.mock.calls[0][0].where;
    expect(where.domainId).toBe(DOMAIN_ID);
  });
});

describe("auto-assign action: how many reviewers each application gets", () => {
  const setup = (applicants: string, existing: string[] = []) => {
    mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValue({
      id: CYCLE_ID,
      generalRubricVersionId: "rubric-general",
      applicants,
    });
    mockPrisma.cycleReviewer.findMany.mockResolvedValue(["rev-1", "rev-2", "rev-3"].map((id) => ({ id, reviews: [] })));
    mockPrisma.domainApplication.findMany.mockResolvedValue([
      { id: "da-1", reviews: existing.map((cycleReviewerId) => ({ cycleReviewerId })) },
    ]);
  };
  const assignedReviewers = () => vi.mocked(createReviews).mock.calls[0][0].rows.map((r) => r.cycleReviewerId);

  it("assigns reviewersPerApplication on a Students cycle", async () => {
    setup("Students");
    expect(await ((await callAction()) as Response).json()).toEqual({ assigned: 2 });
    expect(assignedReviewers()).toEqual(["rev-1", "rev-2"]);
  });

  it.each(["Interns", "LabMembers"])("assigns the whole pool on a %s cycle", async (applicants) => {
    setup(applicants);
    expect(await ((await callAction()) as Response).json()).toEqual({ assigned: 3 });
    expect(assignedReviewers()).toEqual(["rev-1", "rev-2", "rev-3"]);
  });

  it("keeps existing assignments and adds only the pool members still missing", async () => {
    setup("Interns", ["rev-1", "rev-3"]);
    expect(await ((await callAction()) as Response).json()).toEqual({ assigned: 1 });
    expect(assignedReviewers()).toEqual(["rev-2"]);
  });
});

beforeEach(async () => {
  const roles = await import("~/lib/roles");
  vi.mocked(roles.isCycleAdmin).mockImplementation(async (userId) => !!(await roles.isCore(userId)));
});
