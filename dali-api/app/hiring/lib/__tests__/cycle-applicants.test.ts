import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/core-hiring.server", () => ({
  getCoreDomain: vi.fn().mockResolvedValue({ id: "core" }),
  defaultCoreReviewerIds: vi.fn().mockResolvedValue(["senior-1"]),
  isCoreCycleEligible: vi.fn(),
  coreOnAccept: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { emitMany } from "~/lib/events/emit.server";
import { changeApplicants } from "~/hiring/lib/cycle-applicants.server";
import { defaultTimeline } from "~/hiring/lib/cycle-timeline";

const mockPrisma = prisma as unknown as Record<string, any>;

function cycle(applicants: string, status = "Draft") {
  mockPrisma.applicationCycle.findUniqueOrThrow.mockResolvedValue({
    applicants,
    statusUpdates: [{ newStatus: status }],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  const model = () => ({
    deleteMany: vi.fn(),
    createMany: vi.fn(),
    createManyAndReturn: vi.fn().mockResolvedValue([]),
    findMany: vi.fn().mockResolvedValue([]),
    upsert: vi.fn(),
  });
  mockPrisma.applicationCycle = { findUniqueOrThrow: vi.fn(), update: vi.fn() };
  mockPrisma.cycleReviewer = model();
  mockPrisma.cycleInterviewer = model();
  mockPrisma.interviewAssignment = model();
  mockPrisma.domainApplicationCycle = model();
  mockPrisma.$transaction = vi.fn(async (fn: any) => fn(mockPrisma));
});

describe("changeApplicants", () => {
  it("only changes a Draft cycle", async () => {
    cycle("Students", "Open");
    expect(await changeApplicants("c1", "Interns", true)).toBe("not-draft");
    expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
  });

  it("needs an Admin to move into or out of Lab members", async () => {
    cycle("Students");
    expect(await changeApplicants("c1", "LabMembers", false)).toBe("admin-only");
    cycle("LabMembers");
    expect(await changeApplicants("c1", "Students", false)).toBe("admin-only");
  });

  it("switches Students to Interns with the new group's stages and keeps the domains", async () => {
    cycle("Students");
    expect(await changeApplicants("c1", "Interns", false)).toBeNull();
    expect(mockPrisma.applicationCycle.update.mock.calls[0][0].data).toEqual({
      applicants: "Interns",
      hasChallenges: false,
      hasInterviews: false,
      anonymizeReview: false,
      // Interns: one round straight from review, no interviews.
      timeline: defaultTimeline({ firstDelib: false, interviews: false }),
    });
    expect(mockPrisma.domainApplicationCycle.deleteMany).not.toHaveBeenCalled();
  });

  it("into Lab members: drops the real domains and their people, then links CORE with seeded reviewers", async () => {
    cycle("Students");
    await changeApplicants("c1", "LabMembers", true);
    const where = { applicationCycleId: "c1", domainId: { not: "core" } };
    expect(mockPrisma.domainApplicationCycle.deleteMany).toHaveBeenCalledWith({ where });
    expect(mockPrisma.cycleReviewer.findMany.mock.calls[0][0].where).toEqual({
      domainId: { not: "core" },
      applicationCycleId: "c1",
    });
    expect(mockPrisma.domainApplicationCycle.upsert).toHaveBeenCalled();
    expect(mockPrisma.cycleReviewer.createManyAndReturn.mock.calls[0][0].data).toEqual([
      { userId: "senior-1", applicationCycleId: "c1", domainId: "core" },
    ]);
  });

  it("out of Lab members: drops CORE and its reviewers", async () => {
    cycle("LabMembers");
    mockPrisma.cycleReviewer.findMany.mockResolvedValue([{ id: "r1", userId: "senior-1", domainId: "core" }]);
    await changeApplicants("c1", "Students", true, { userId: "lead-1" });
    const where = { applicationCycleId: "c1", domainId: "core" };
    expect(mockPrisma.domainApplicationCycle.deleteMany).toHaveBeenCalledWith({ where });
    expect(mockPrisma.cycleReviewer.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["r1"] } } });
    expect(vi.mocked(emitMany).mock.calls[0]![1]).toEqual([
      {
        type: "hiring.cycle.reviewer.removed",
        entityId: "r1",
        actor: { kind: "member", userId: "lead-1" },
        data: { cycleId: "c1", userId: "senior-1", domainId: "core", deletedReviews: 0, source: "applicants-changed" },
        request: undefined,
      },
    ]);
    expect(mockPrisma.domainApplicationCycle.upsert).not.toHaveBeenCalled();
  });
});
