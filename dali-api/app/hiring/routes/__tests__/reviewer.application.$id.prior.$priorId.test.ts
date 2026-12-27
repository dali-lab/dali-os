import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/hiring/lib/anonymization.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/anonymization.server")>()),
  applicationBlindLabel: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { hasCycleAccess } from "~/lib/roles";
import { applicationBlindLabel } from "~/hiring/lib/anonymization.server";
import { handle, loader } from "~/hiring/routes/reviewer.application.$id.prior.$priorId";

const mockPrisma = prisma as unknown as Record<string, any>;

const REVIEWER_ID = "user-1";
const CURRENT_ID = "app-current";
const PRIOR_ID = "app-prior";
const CYCLE_ID = "cycle-1";
const APPLICANT_ID = "applicant-1";

function makeRequest() {
  return new Request(
    `http://localhost/hiring/reviewer/application/${CURRENT_ID}/prior/${PRIOR_ID}`,
  );
}

function callLoader() {
  return loader({
    request: makeRequest(),
    params: { id: CURRENT_ID, priorId: PRIOR_ID },
    context: {},
  } as any);
}

function makeCurrent(overrides: Partial<any> = {}) {
  return {
    id: CURRENT_ID,
    userId: APPLICANT_ID,
    applicationCycleId: CYCLE_ID,
    ...overrides,
  };
}

function makePrior(overrides: Partial<any> = {}) {
  return {
    id: PRIOR_ID,
    userId: APPLICANT_ID,
    answers: {},
    applicationType: "Standard",
    applicationFormVersion: { id: "gcv-1", questions: [] },
    applicationCycle: { name: "Spring 2025" },
    statusUpdates: [{ newStatus: "Submitted", createdAt: new Date("2025-01-10") }],
    domainApplications: [],
    user: {
      id: APPLICANT_ID,
      firstName: "Ada",
      lastName: "Lovelace",
      daliEmail: "ada@dali.dartmouth.edu",
    },
    ...overrides,
  };
}

function setupCurrentAndPrior(current: any, prior: any) {
  mockPrisma.application.findUnique.mockImplementation(({ where }: any) => {
    if (where.id === CURRENT_ID) return Promise.resolve(current);
    if (where.id === PRIOR_ID) return Promise.resolve(prior);
    return Promise.resolve(null);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.application = {
    findUnique: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
  };
  vi.mocked(applicationBlindLabel).mockResolvedValue(null);

  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: REVIEWER_ID, email: "rev@x.com", type: "user" },
  } as any);
  vi.mocked(hasCycleAccess).mockResolvedValue(true);
});

describe("reviewer.application.$id.prior.$priorId loader", () => {
  it("404s when the prior application belongs to a different applicant", async () => {
    setupCurrentAndPrior(makeCurrent(), makePrior({ userId: "someone-else" }));

    let thrown: any;
    try {
      await callLoader();
    } catch (e) {
      thrown = e;
    }

    expect(thrown).toBeInstanceOf(Response);
    expect(thrown.status).toBe(404);
  });

  it("404s when the prior id is the current application", async () => {
    setupCurrentAndPrior(makeCurrent(), makePrior({ id: CURRENT_ID }));

    let thrown: any;
    try {
      await callLoader();
    } catch (e) {
      thrown = e;
    }

    expect(thrown).toBeInstanceOf(Response);
    expect(thrown.status).toBe(404);
  });

  it("404s when the prior application is still a draft", async () => {
    setupCurrentAndPrior(
      makeCurrent(),
      makePrior({ statusUpdates: [{ newStatus: "Draft", createdAt: new Date("2025-01-10") }] }),
    );

    let thrown: any;
    try {
      await callLoader();
    } catch (e) {
      thrown = e;
    }

    expect(thrown).toBeInstanceOf(Response);
    expect(thrown.status).toBe(404);
  });

  it("redirects to login when hasCycleAccess denies", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    setupCurrentAndPrior(makeCurrent(), makePrior());

    let thrown: any;
    try {
      await callLoader();
    } catch (e) {
      thrown = e;
    }

    expect(thrown).toBeInstanceOf(Response);
    expect(thrown.status).toBe(302);
  });

  it("blinds the prior application while the current application is blinded", async () => {
    setupCurrentAndPrior(makeCurrent(), makePrior());
    vi.mocked(applicationBlindLabel).mockResolvedValue("Applicant 3");
    mockPrisma.cycleReviewer.findMany.mockResolvedValue([{ domainId: "eng" }]);

    const result: any = await callLoader();

    expect(applicationBlindLabel).toHaveBeenCalledWith({
      cycleId: CYCLE_ID,
      applicationId: CURRENT_ID,
      domainIds: ["eng"],
    });
    expect(result.application.user.firstName).toBe("Applicant 3");
    expect(result.application.user.lastName).toBe("");
    expect(result.application.user.daliEmail).toBeNull();
    expect(result.blinded).toBe(true);
  });

  it("shows the real name when not blinded", async () => {
    setupCurrentAndPrior(makeCurrent(), makePrior());

    const result: any = await callLoader();

    expect(result.application.user.firstName).toBe("Ada");
    expect(result.application.user.lastName).toBe("Lovelace");
    expect(result.blinded).toBe(false);
  });

  it("leads back to the review of the domain it was opened from", async () => {
    setupCurrentAndPrior(makeCurrent(), makePrior());
    const data = await loader({
      request: new Request(`http://localhost/hiring/reviewer/application/${CURRENT_ID}/prior/${PRIOR_ID}?domain=eng`),
      params: { id: CURRENT_ID, priorId: PRIOR_ID },
      context: {},
    } as any);
    expect(handle.breadcrumbTrail(data)[1]).toMatchObject({ to: `/hiring/reviewer/application/${CURRENT_ID}?domain=eng` });
  });

  it("asks only for domains that were sent, and drops the leads-only note", async () => {
    setupCurrentAndPrior(
      makeCurrent(),
      makePrior({ domainApplications: [{ id: "da-1", answers: {}, interviewPrepNote: "Ask about the gap", closureReason: "AcceptedElsewhere", closedAt: new Date() }] }),
    );
    const result: any = await callLoader();
    const priorQuery = mockPrisma.application.findUnique.mock.calls.find(([q]: any) => q.where.id === PRIOR_ID)[0];
    expect(priorQuery.include.domainApplications.where).toEqual({ selected: true, submittedAt: { not: null } });
    expect(result.application.domainApplications[0]).toMatchObject({ interviewPrepNote: null, closureReason: null, closedAt: null });
  });

  it("never includes reviews, decisions, or existingReview in the payload", async () => {
    setupCurrentAndPrior(makeCurrent(), makePrior());

    const result: any = await callLoader();

    expect(result).not.toHaveProperty("reviews");
    expect(result).not.toHaveProperty("decisions");
    expect(result).not.toHaveProperty("existingReview");
  });
});
