import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({
  currentTermMemberWhere: vi.fn().mockResolvedValue({ active: true }),
}));

import { prisma } from "~/lib/db.server";
import { emitMany } from "~/lib/events/emit.server";
import { addDomainMentors, domainMentorIds } from "~/hiring/lib/cycle-rosters.server";

const mockPrisma = prisma as unknown as Record<string, any>;

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.user = { findMany: vi.fn().mockResolvedValue([{ id: "m1" }, { id: "m2" }]) };
  mockPrisma.cycleReviewer = {
    createManyAndReturn: vi.fn().mockResolvedValue([{ id: "r1", userId: "m1", domainId: "d1" }]),
  };
  mockPrisma.cycleInterviewer = {
    createManyAndReturn: vi.fn().mockResolvedValue([
      { id: "i1", userId: "m1", domainId: "d1", interviewRoundId: "iv2" },
      { id: "i2", userId: "m2", domainId: "d1", interviewRoundId: "iv2" },
    ]),
  };
  mockPrisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
});

describe("domainMentorIds", () => {
  it("finds active members at P3 in the domain", async () => {
    expect(await domainMentorIds("d1")).toEqual(["m1", "m2"]);
    expect(mockPrisma.user.findMany.mock.calls[0][0].where).toEqual({
      active: true,
      domainEligibilities: { some: { domainId: "d1", level: "P3" } },
    });
  });
});

describe("domainMentorIds for Core", () => {
  it("draws a Core cycle's mentors from P3 Core hires, with no system-domain filter", async () => {
    await domainMentorIds("domain_core_system");
    expect(mockPrisma.user.findMany.mock.calls[0][0].where).toEqual({
      active: true,
      domainEligibilities: { some: { domainId: "domain_core_system", level: "P3" } },
    });
  });
});

describe("addDomainMentors events", () => {
  const request = new Request("http://localhost/hiring");

  it("emits one added event per new interviewer, with the actor and the mentors source", async () => {
    await addDomainMentors("c1", "d1", "interviewer", request, "iv2", "lead-1");

    expect(emitMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(emitMany).mock.calls[0]![1]).toEqual([
      {
        type: "hiring.cycle.interviewer.added",
        entityId: "i1",
        actor: { kind: "member", userId: "lead-1" },
        data: { cycleId: "c1", userId: "m1", domainId: "d1", interviewRoundId: "iv2", source: "mentors" },
        request,
      },
      expect.objectContaining({ entityId: "i2" }),
    ]);
  });

  it("emits nothing when nobody was added", async () => {
    mockPrisma.cycleReviewer.createManyAndReturn.mockResolvedValue([]);
    await addDomainMentors("c1", "d1", "reviewer", request, undefined, "lead-1");
    mockPrisma.user.findMany.mockResolvedValue([]);
    await addDomainMentors("c1", "d1", "reviewer", request, undefined, "lead-1");
    expect(vi.mocked(emitMany).mock.calls.every((c) => c[1].length === 0)).toBe(true);
  });
});

describe("addDomainMentors", () => {
  it("adds them as reviewers for that domain, skipping anyone already there", async () => {
    expect(await addDomainMentors("c1", "d1", "reviewer")).toBe(1);
    expect(mockPrisma.cycleReviewer.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        { userId: "m1", applicationCycleId: "c1", domainId: "d1" },
        { userId: "m2", applicationCycleId: "c1", domainId: "d1" },
      ],
      skipDuplicates: true,
    });
    expect(mockPrisma.cycleInterviewer.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("adds them as interviewers when asked", async () => {
    expect(await addDomainMentors("c1", "d1", "interviewer")).toBe(2);
    expect(mockPrisma.cycleReviewer.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("adds interviewers to the first round unless another is named", async () => {
    await addDomainMentors("c1", "d1", "interviewer");
    await addDomainMentors("c1", "d1", "interviewer", undefined, "iv2");
    const rounds = mockPrisma.cycleInterviewer.createManyAndReturn.mock.calls.map((c: any[]) =>
      [...new Set(c[0].data.map((d: any) => d.interviewRoundId))],
    );
    expect(rounds).toEqual([["interviews"], ["iv2"]]);
  });

  it("does nothing when the domain has no mentors", async () => {
    mockPrisma.user.findMany.mockResolvedValue([]);
    expect(await addDomainMentors("c1", "d1", "reviewer")).toBe(0);
    expect(mockPrisma.cycleReviewer.createManyAndReturn).not.toHaveBeenCalled();
  });
});
