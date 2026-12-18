import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/mcp/registry", () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  return { McpError, McpNotFoundError, McpForbiddenError, McpInvalidError };
});

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, hasCycleAccess: vi.fn(), getUserRoles: vi.fn() };
});
vi.mock("~/hiring/lib/confidentiality", async (importOriginal) => ({
  // Keep the pure access helpers real; only the DB-backed state is stubbed.
  ...(await importOriginal<typeof import("~/hiring/lib/confidentiality")>()),
  getCycleConfidentialityState: vi.fn(),
  requireApiSignedOrForbidden: vi.fn(),
}));
vi.mock("~/hiring/lib/rubric-criteria", () => ({
  buildCriteriaLabelMap: vi.fn().mockResolvedValue({}),
}));

import { prisma } from "~/lib/db.server";
import { getUserRoles, hasCycleAccess } from "~/lib/roles";
import { getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import { GET_APPLICATION_TOOL, runGetApplication } from "../get-application";

const mockPrisma = prisma as unknown as {
  domainApplication: { findUnique: ReturnType<typeof vi.fn> };
  domainApplicationCycle: { findUnique: ReturnType<typeof vi.fn> };
  rubricVersion: { findUnique: ReturnType<typeof vi.fn> };
  collabDocumentVersion: { findMany: ReturnType<typeof vi.fn> };
  cycleReviewer: { findFirst: ReturnType<typeof vi.fn> };
};

const fakeDa = {
  id: "da1",
  domainId: "dom1",
  answers: {},
  interviewPrepNote: null,
  challengeVersion: null,
  domain: { id: "dom1", name: "Design" },
  application: {
    id: "app1",
    applicationCycleId: "cy1",
    answers: {},
    user: { firstName: "Alice", lastName: "Smith" },
    generalChallengeVersion: null,
    applicationFormVersion: null,
    applicationCycle: {
      id: "cy1",
      generalRubricVersionId: null,
    },
  },
  reviews: [],
  decisions: [],
  interviews: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  // Default to a Core caller so the per-domain reviewer check is bypassed;
  // reviewer-scoped tests override this.
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isDomainLead: false } as any);
  (prisma as any).applicationCycle.findUniqueOrThrow.mockResolvedValue({
    anonymizeReview: false,
    closeDate: null,
    timeline: null,
    domains: [],
    statusUpdates: [],
  });
});

describe("get_application", () => {
  it("requires mcp:read scope", () => {
    expect(GET_APPLICATION_TOOL.requiredScope).toBe("mcp:read");
  });

  it("throws 404 when domain application not found", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(null);
    await expect(runGetApplication("u1", { domainApplicationId: "nope" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("throws forbidden when caller has no cycle access", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(fakeDa);
    vi.mocked(hasCycleAccess).mockResolvedValue(false);
    await expect(runGetApplication("u1", { domainApplicationId: "da1" })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("throws forbidden when a reviewer requests an out-of-domain application", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(fakeDa);
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isDomainLead: false } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    await expect(runGetApplication("u1", { domainApplicationId: "da1" })).rejects.toMatchObject({
      status: 403,
    });
    expect(mockPrisma.cycleReviewer.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", applicationCycleId: "cy1", domainId: "dom1" },
      select: { id: true },
    });
  });

  it.each([
    { isCore: true, isDomainLead: false },
    { isCore: false, isDomainLead: true },
  ])("limits %o to the domains they review on a Lab members cycle", async (flags) => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(fakeDa);
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: false, ...flags } as any);
    (prisma as any).applicationCycle.findUnique.mockResolvedValue({ applicants: "LabMembers" });
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue(null);
    await expect(runGetApplication("u1", { domainApplicationId: "da1" })).rejects.toMatchObject({
      status: 403,
    });
    expect(mockPrisma.cycleReviewer.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", applicationCycleId: "cy1", domainId: "dom1" },
      select: { id: true },
    });
    (prisma as any).applicationCycle.findUnique.mockReset();
  });

  it("allows a reviewer assigned to the application's domain", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(fakeDa);
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isDomainLead: false } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr1" });
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "signed",
      activeVersionId: "v1",
      exempt: false,
    });
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);
    mockPrisma.rubricVersion.findUnique.mockResolvedValue(null);
    mockPrisma.collabDocumentVersion.findMany.mockResolvedValue([]);

    const result = await runGetApplication("u1", { domainApplicationId: "da1" }) as any;
    expect(result).toMatchObject({ domainApplication: { id: "da1" } });
  });

  it("throws forbidden when confidentiality not signed", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(fakeDa);
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "unsigned",
      activeVersionId: "v1",
      exempt: false,
    });
    await expect(runGetApplication("u1", { domainApplicationId: "da1" })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("returns full context for a signed caller", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(fakeDa);
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "signed",
      activeVersionId: "v1",
      exempt: false,
    });
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);
    mockPrisma.rubricVersion.findUnique.mockResolvedValue(null);
    mockPrisma.collabDocumentVersion.findMany.mockResolvedValue([]);

    const result = await runGetApplication("u1", { domainApplicationId: "da1" }) as any;
    expect(result).toMatchObject({
      domainApplication: { id: "da1" },
      application: { id: "app1", applicant: { firstName: "Alice" } },
      reviews: [],
      decisions: [],
      interviews: [],
    });
  });

  it.each([
    [true, "Applicant 1"],
    [false, "Alice"],
  ])("with blind review %s, shows the applicant as %s (A1)", async (anonymizeReview, name) => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue({ ...fakeDa, decisions: [] });
    (prisma as any).applicationCycle.findUniqueOrThrow.mockResolvedValue({
      anonymizeReview,
      closeDate: null,
      timeline: null,
      domains: [],
      statusUpdates: [{ newStatus: "Open" }],
    });
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "signed",
      activeVersionId: "v1",
      exempt: false,
    });
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);
    mockPrisma.rubricVersion.findUnique.mockResolvedValue(null);
    mockPrisma.collabDocumentVersion.findMany.mockResolvedValue([]);
    (prisma as any).application.findMany.mockResolvedValue([{ id: "app1" }]);
    (prisma as any).domainApplication.findMany.mockImplementation(async ({ where }: any) =>
      where.id ? [{ id: "da1", domainId: "dom1", applicationId: "app1" }] : [],
    );

    const result = (await runGetApplication("u1", { domainApplicationId: "da1" })) as any;
    expect(result.application.applicant.firstName).toBe(name);
  });
});

describe("get_application interview rounds", () => {
  const round = (id: string, status: string) => ({
    id,
    status,
    startTime: new Date("2026-10-01T15:00:00Z"),
    endTime: new Date("2026-10-01T15:30:00Z"),
    room: null,
    assignments: [
      { id: `${id}-a`, cycleInterviewer: { user: { firstName: "Ada", lastName: "Lovelace" } } },
    ],
  });

  it("queries every scheduled or completed round and returns each with its notes", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue({
      ...fakeDa,
      interviews: [round("iv2", "Scheduled"), round("iv1", "Completed")],
    });
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({
      status: "signed",
      activeVersionId: "v1",
      exempt: false,
    });
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);
    mockPrisma.rubricVersion.findUnique.mockResolvedValue(null);
    mockPrisma.collabDocumentVersion.findMany.mockResolvedValue([
      { name: "interview:iv1:notes", plainText: "first round" },
      { name: "interview:iv2:rec-notes-iv2-a", plainText: "second round rec" },
    ]);

    const result = (await runGetApplication("u1", { domainApplicationId: "da1" })) as any;
    expect(mockPrisma.domainApplication.findUnique.mock.calls.at(-1)![0].include.interviews).not.toHaveProperty("take");
    expect(result.interviews.map((i: any) => i.id)).toEqual(["iv2", "iv1"]);
    expect(result.interviews[1].jointNotes).toBe("first round");
    expect(result.interviews[0].assignments[0].recNotes).toBe("second round rec");
    expect(mockPrisma.collabDocumentVersion.findMany.mock.calls.at(-1)![0].where.name.in).toEqual(
      expect.arrayContaining(["interview:iv1:notes", "interview:iv2:notes"]),
    );
  });
});

describe("get_application lead-only sections", () => {
  const leadOnlyDa = {
    ...fakeDa,
    interviewPrepNote: "Ask about the rollback plan",
    reviews: [
      { id: "submitted", submittedAt: new Date("2026-10-01"), rubricVersionId: null },
      { id: "draft", submittedAt: null, rubricVersionId: null },
    ],
    decisions: [
      { id: "released", stage: "Released", type: "Accepted" },
      { id: "draft", stage: "Draft", type: "Rejected" },
      { id: "final", stage: "Final", type: "Rejected" },
    ],
    interviews: [
      {
        id: "iv1",
        status: "Completed",
        startTime: new Date("2026-10-01T15:00:00Z"),
        endTime: new Date("2026-10-01T15:30:00Z"),
        room: null,
        assignments: [{ id: "a1", cycleInterviewer: { user: { firstName: "Ada", lastName: "Lovelace" } } }],
      },
    ],
  };

  const setup = (roles: Record<string, boolean>) => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(leadOnlyDa);
    vi.mocked(hasCycleAccess).mockResolvedValue(true);
    vi.mocked(getUserRoles).mockResolvedValue(roles as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr1" });
    vi.mocked(getCycleConfidentialityState).mockResolvedValue({ status: "signed", activeVersionId: "v1", exempt: false });
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);
    mockPrisma.rubricVersion.findUnique.mockResolvedValue(null);
    mockPrisma.collabDocumentVersion.findMany.mockImplementation(async ({ where }: any) =>
      [
        { name: "interview:iv1:notes", plainText: "joint" },
        { name: "interview:iv1:rec-notes-a1", plainText: "private rec" },
      ].filter((r) => where.name.in.includes(r.name)),
    );
  };

  it("hides drafts, unreleased decisions, rec notes and the prep note from a plain reviewer", async () => {
    setup({ isAdmin: false, isCore: false, isDomainLead: false });
    const result = (await runGetApplication("u1", { domainApplicationId: "da1" })) as any;
    expect(result.reviews.map((r: any) => r.id)).toEqual(["submitted"]);
    expect(result.decisions.map((d: any) => d.id)).toEqual(["released"]);
    expect(result.domainApplication.interviewPrepNote).toBeNull();
    expect(result.interviews[0].jointNotes).toBe("joint");
    expect(result.interviews[0].assignments[0].recNotes).toBeNull();
    expect(mockPrisma.collabDocumentVersion.findMany.mock.calls.at(-1)![0].where.name.in).toEqual(["interview:iv1:notes"]);
  });

  it("shows a lead everything", async () => {
    setup({ isAdmin: false, isCore: true, isDomainLead: false });
    const result = (await runGetApplication("u1", { domainApplicationId: "da1" })) as any;
    expect(result.reviews.map((r: any) => r.id)).toEqual(["submitted", "draft"]);
    expect(result.decisions.map((d: any) => d.id)).toEqual(["released", "draft", "final"]);
    expect(result.domainApplication.interviewPrepNote).toBe("Ask about the rollback plan");
    expect(result.interviews[0].assignments[0].recNotes).toBe("private rec");
  });
});
