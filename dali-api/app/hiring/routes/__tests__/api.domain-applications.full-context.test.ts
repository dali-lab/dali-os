import { describe, it, expect, beforeEach, vi, type Mock } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn(async (key: string) => `https://s3.example.com/signed/${key}`) }));
vi.mock("~/hiring/lib/anonymization.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/anonymization.server")>()),
  domainApplicationBlindLabel: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getUserRoles, hasCycleAccess, isCoreCycle } from "~/lib/roles";
import { domainApplicationBlindLabel } from "~/hiring/lib/anonymization.server";
import { loader } from "~/hiring/routes/api.domain-applications.$id.full-context";

const mockPrisma = prisma as unknown as {
  domainApplication: { findUnique: Mock<(...args: unknown[]) => Promise<Record<string, unknown> | null>> };
  domainApplicationCycle: { findUnique: ReturnType<typeof vi.fn> };
  rubricVersion: {
    findUnique: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
  };
  collabDocumentVersion: { findMany: ReturnType<typeof vi.fn> };
  cycleReviewer: { findFirst: ReturnType<typeof vi.fn> };
};

const USER_ID = "user-1";
const DA_ID = "da-1";
const CYCLE_ID = "cycle-1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(domainApplicationBlindLabel).mockResolvedValue(null);
  (mockPrisma as any).domainApplication = { findUnique: vi.fn() };
  (mockPrisma as any).domainApplicationCycle = { findUnique: vi.fn() };
  (mockPrisma as any).rubricVersion = { findUnique: vi.fn(), findMany: vi.fn() };
  (mockPrisma as any).collabDocumentVersion = { findMany: vi.fn() };
  (mockPrisma as any).cycleReviewer = { findFirst: vi.fn() };
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID },
  } as any);
  // Default to a Core caller so the per-domain reviewer check is bypassed;
  // reviewer-scoped tests override this.
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isDomainLead: false } as any);
});

function makeRequest() {
  return new Request(`http://localhost/api/domain-applications/${DA_ID}/full-context`);
}

function setupHappyPathDomainApp() {
  mockPrisma.domainApplication.findUnique.mockResolvedValue({
    id: DA_ID,
    domainId: "dom-1",
    answers: { q1: "challenge answer" },
    challengeFormVersion: {
      questions: [{ key: "q1", data: { label: "Q1" } }],
    },
    domain: { id: "dom-1", name: "Engineering" },
    application: {
      id: "app-1",
      answers: { g1: "general answer" },
      applicationCycleId: CYCLE_ID,
      user: { firstName: "Ada", lastName: "Lovelace" },
      applicationFormVersion: {
        questions: [{ key: "g1", data: { label: "G1" } }],
      },
      applicationCycle: { id: CYCLE_ID, generalRubricVersionId: "grv-1" },
    },
    reviews: [
      {
        id: "rev-1",
        scores: { c1: 4 },
        rubricVersionId: "drv-1",
        feedback: "good",
        rejectionRationale: "",
        overallRecommendation: "Hire",
        submittedAt: new Date("2026-04-01T00:00:00Z"),
        cycleReviewer: {
          daliMember: { firstName: "Rev", lastName: "Iewer" },
        },
      },
    ],
    decisions: [
      {
        id: "dec-1",
        type: "InvitedToInterview",
        stage: "Draft",
        notes: "moved from Initial delibs",
        createdAt: new Date("2026-04-15T00:00:00Z"),
        madeBy: { firstName: "Lead", lastName: "User" },
      },
    ],
    interviews: [
      {
        id: "iv-1",
        status: "Completed",
        startTime: new Date("2026-04-20T15:00:00Z"),
        recommendation: "Hire",
        assignments: [
          {
            id: "asg-1",
            cycleInterviewer: { user: { firstName: "Int", lastName: "Erviewer" } },
          },
        ],
      },
    ],
  });
  // Latest collab snapshots for the interview's notes docs.
  mockPrisma.collabDocumentVersion.findMany.mockResolvedValue([
    { name: "interview:iv-1:notes", plainText: "Discussed the rollback plan." },
    { name: "interview:iv-1:rec-notes-asg-1", plainText: "Would hire again." },
  ]);
  // Current domain rubric version for the cycle.
  mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({
    rubricVersionId: "drv-1",
  });
  // General-form rubric criteria (fetched directly by the endpoint).
  mockPrisma.rubricVersion.findUnique.mockResolvedValue({
    criteria: [{ key: "g1c", label: "General", maxScore: 5 }],
  });
  // Resolver queries: first the direct versions (current + pinned), then the
  // history scan over the same rubricId.
  mockPrisma.rubricVersion.findMany
    .mockResolvedValueOnce([
      {
        id: "drv-1",
        rubricId: "rub-1",
        versionNumber: 1,
        criteria: [{ key: "c1", label: "Craft", maxScore: 5 }],
      },
    ])
    .mockResolvedValueOnce([
      { criteria: [{ key: "c1", label: "Craft", maxScore: 5 }] },
    ]);
}

describe("GET /api/hiring/domain-applications/:id/full-context", () => {
  it("returns the bundled applicant context for an authorized user", async () => {
    setupHappyPathDomainApp();
    vi.mocked(hasCycleAccess).mockResolvedValue(true);

    const res = await loader({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(200);
    const json: any = await res.json();
    expect(json.application.applicant).toEqual({ firstName: "Ada", lastName: "Lovelace" });
    expect(json.application.answers).toEqual({ g1: "general answer" });
    expect(json.application.generalQuestions).toEqual([{ key: "g1", data: { label: "G1" } }]);
    expect(json.domainApplication.id).toBe(DA_ID);
    expect(json.domainApplication.answers).toEqual({ q1: "challenge answer" });
    expect(json.domainApplication.domain).toEqual({ id: "dom-1", name: "Engineering" });
    expect(json.domainApplication.challengeQuestions).toEqual([
      { key: "q1", data: { label: "Q1" } },
    ]);
    expect(json.reviews).toHaveLength(1);
    expect(json.reviews[0].overallRecommendation).toBe("Hire");
    expect(json.reviews[0].feedback).toBe("good");
    expect(json.reviews[0].rejectionRationale).toBe("");
    expect(json.decisions).toHaveLength(1);
    expect(json.decisions[0].notes).toBe("moved from Initial delibs");
    // The bundle carries the latest interview with resolved collab notes.
    expect(json.interviews).toHaveLength(1);
    expect(json.interviews[0].recommendation).toBe("Hire");
    expect(json.interviews[0].jointNotes).toBe("Discussed the rollback plan.");
    expect(json.interviews[0].assignments[0].recNotes).toBe("Would hire again.");
    // Criteria are now returned as a resolved key -> meta map (resilient to
    // rubric edits) rather than separate general/domain arrays.
    expect(json.criteriaByKey.g1c).toEqual({ label: "General", maxScore: 5, description: undefined });
    expect(json.criteriaByKey.c1).toEqual({ label: "Craft", maxScore: 5, description: undefined });
    expect(hasCycleAccess).toHaveBeenCalledWith(USER_ID, CYCLE_ID);
  });

  it("returns shared answer rows with presigned links for every uploaded file", async () => {
    setupHappyPathDomainApp();
    mockPrisma.domainApplication.findUnique.mockResolvedValue({
      ...(await mockPrisma.domainApplication.findUnique()),
      answers: { q1: ["uploads/a/one.pdf", "uploads/a/two.pdf"], hid: "stale" },
      challengeFormVersion: {
        questions: [
          { key: "q1", type: "file", required: false, data: { label: "Samples" } },
          { key: "brk", type: "pageBreak", required: false, data: { label: "Page 2" } },
        ],
      },
    });
    const res = await loader({ request: makeRequest(), params: { id: DA_ID } } as any);
    const json = await res.json();
    expect(json.domainApplication.answerRows).toEqual([
      {
        key: "q1",
        label: "Samples",
        value: "one.pdf, two.pdf",
        files: [
          { name: "one.pdf", key: "uploads/a/one.pdf", href: "https://s3.example.com/signed/uploads/a/one.pdf" },
          { name: "two.pdf", key: "uploads/a/two.pdf", href: "https://s3.example.com/signed/uploads/a/two.pdf" },
        ],
      },
    ]);
  });

  it("hides the applicant's name while the application is blinded", async () => {
    setupHappyPathDomainApp();
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(domainApplicationBlindLabel).mockResolvedValue("Applicant 2");

    const res = await loader({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    const json: any = await res.json();
    expect(json.application.applicant).toEqual({ firstName: "Applicant 2", lastName: "" });
  });

  it("returns 403 when the user does not have cycle access", async () => {
    setupHappyPathDomainApp();
    vi.mocked(hasCycleAccess).mockResolvedValue(false);

    const res = await loader({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(403);
  });

  it("returns 403 when a reviewer requests an application outside their assigned domain", async () => {
    setupHappyPathDomainApp();
    // Cycle access passes (they review some domain in this cycle), but they are
    // not assigned to this application's domain.
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isDomainLead: false } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);

    const res = await loader({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(403);
    expect(mockPrisma.cycleReviewer.findFirst).toHaveBeenCalledWith({
      where: { userId: USER_ID, applicationCycleId: CYCLE_ID, domainId: "dom-1" },
      select: { id: true },
    });
  });

  it("returns the context when a reviewer is assigned to the application's domain", async () => {
    setupHappyPathDomainApp();
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isDomainLead: false } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr-1" });

    const res = await loader({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(200);
    const json: any = await res.json();
    expect(json.domainApplication.id).toBe(DA_ID);
  });

  it("holds Core to their assigned domains on a Lab members cycle", async () => {
    setupHappyPathDomainApp();
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isDomainLead: true, isAdmin: false } as any);
    vi.mocked(isCoreCycle).mockResolvedValueOnce(true);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);

    const res = await loader({ request: makeRequest(), params: { id: DA_ID }, context: {} } as any);

    expect(res.status).toBe(403);
  });

  it("keeps lead-only sections from an assigned reviewer", async () => {
    setupHappyPathDomainApp();
    const base: any = await mockPrisma.domainApplication.findUnique();
    mockPrisma.domainApplication.findUnique.mockResolvedValue({
      ...base,
      interviewPrepNote: "Ask about scaling",
      reviews: [...base.reviews, { ...base.reviews[0], id: "rev-draft", submittedAt: null }],
      decisions: [...base.decisions, { ...base.decisions[0], id: "dec-released", stage: "Released" }],
    });
    mockPrisma.collabDocumentVersion.findMany.mockImplementation(async ({ where }: any) =>
      [
        { name: "interview:iv-1:notes", plainText: "Discussed the rollback plan." },
        { name: "interview:iv-1:rec-notes-asg-1", plainText: "Would hire again." },
      ].filter((r) => where.name.in.includes(r.name)),
    );
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isDomainLead: false } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr-1" });

    const res = await loader({ request: makeRequest(), params: { id: DA_ID }, context: {} } as any);

    expect(res.status).toBe(200);
    const json: any = await res.json();
    expect(json.reviews.map((r: any) => r.id)).toEqual(["rev-1"]);
    expect(json.decisions.map((d: any) => d.id)).toEqual(["dec-released"]);
    expect(json.domainApplication.interviewPrepNote).toBeNull();
    expect(json.interviews[0].jointNotes).toBe("Discussed the rollback plan.");
    expect(json.interviews[0].assignments[0].recNotes).toBeNull();
  });

  it("gives a lead the in-progress reviews, unreleased decisions and prep note", async () => {
    setupHappyPathDomainApp();
    const base: any = await mockPrisma.domainApplication.findUnique();
    mockPrisma.domainApplication.findUnique.mockResolvedValue({
      ...base,
      interviewPrepNote: "Ask about scaling",
      reviews: [...base.reviews, { ...base.reviews[0], id: "rev-draft", submittedAt: null }],
    });
    vi.mocked(hasCycleAccess).mockResolvedValue(true);

    const json: any = await (await loader({ request: makeRequest(), params: { id: DA_ID }, context: {} } as any)).json();

    expect(json.reviews.map((r: any) => r.id)).toEqual(["rev-1", "rev-draft"]);
    expect(json.decisions.map((d: any) => d.stage)).toEqual(["Draft"]);
    expect(json.domainApplication.interviewPrepNote).toBe("Ask about scaling");
  });

  it("returns 404 when the domain application does not exist", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(null);

    const res = await loader({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(404);
    expect(hasCycleAccess).not.toHaveBeenCalled();
  });

  it("returns 401 when the user is not authenticated", async () => {
    vi.mocked(requireAuth).mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    } as any);

    const res = await loader({
      request: makeRequest(),
      params: { id: DA_ID },
      context: {},
    } as any);

    expect(res.status).toBe(401);
  });
});
