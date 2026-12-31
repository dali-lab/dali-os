import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/admin/lib/eligibility.server", () => ({ applyEligibilityWithNotify: vi.fn(), NOT_A_LEVELED_DOMAIN: "That domain doesn't have levels." }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn(),
}));
vi.mock("../project-assignments.server", () => ({ removeProjectAssignments: vi.fn() }));
vi.mock("../staffing-events.server", () => ({ publishCycleChange: vi.fn() }));
vi.mock("../staffing-waitlist.server", () => ({ possibleHireProblem: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { removeProjectAssignments } from "../project-assignments.server";
import { applyEligibilityWithNotify } from "~/admin/lib/eligibility.server";
import { publishCycleChange } from "../staffing-events.server";
import { possibleHireProblem } from "../staffing-waitlist.server";
import { assignStaffing, setDomainEligibility, StaffingWriteError } from "../staffing-assign.server";

const db = mockedPrisma();
const base = { cycleId: "c1", userId: "u1", actorId: "lead", domains: [] as { domainId: string; level: "P1" | "P2" | "P3" }[] };

beforeEach(() => {
  vi.resetAllMocks();
  db.staffingCycle.findUnique.mockResolvedValue({ id: "c1", termId: "t1" } as never);
  db.project.findUnique.mockResolvedValue({ id: "pB" } as never);
  db.domain.count.mockResolvedValue(1);
  vi.mocked(possibleHireProblem).mockResolvedValue(null);
  db.staffingAssignment.deleteMany.mockResolvedValue({ count: 2 } as never);
  vi.mocked(removeProjectAssignments).mockResolvedValue(1);
  db.staffingAssignment.updateMany.mockResolvedValue({ count: 1 } as never);
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
});

describe("assignStaffing", () => {
  it("replaces Proposed rows on the project with one per domain", async () => {
    const out = await assignStaffing({ ...base, projectId: "pB", domains: [{ domainId: "d1", level: "P2" }] });
    expect(out).toEqual({ proposed: 1, clearedProposed: 2 });
    expect(db.staffingAssignment.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", staffingCycleId: "c1", projectId: { in: ["pB"] }, status: "Proposed" },
    });
    expect(db.staffingAssignment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ projectId: "pB", termId: "t1", status: "Proposed", assignedById: "lead" }),
    });
    expect(removeProjectAssignments).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.assignment.proposed",
      entityId: "u1",
      actor: { kind: "member", userId: "lead" },
      data: {
        cycleId: "c1",
        projectId: "pB",
        fromProjectId: null,
        domains: [{ domainId: "d1", level: "P2" }],
      },
      auditMetadata: { domainId: "d1", level: "P2" },
      request: undefined,
    });
  });

  it("fully unassigns by clearing every Proposed row in the cycle", async () => {
    const out = await assignStaffing({ ...base, projectId: null });
    expect(out).toEqual({ proposed: 0, clearedProposed: 2 });
    expect(db.staffingAssignment.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", staffingCycleId: "c1", status: "Proposed" },
    });
    expect(db.staffingAssignment.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.assignment.proposed",
      entityId: "u1",
      actor: { kind: "member", userId: "lead" },
      data: { cycleId: "c1", projectId: null, fromProjectId: null, domains: null },
      auditMetadata: undefined,
      request: undefined,
    });
  });

  it("emits nothing when there was nothing to clear", async () => {
    db.staffingAssignment.deleteMany.mockResolvedValue({ count: 0 } as never);
    await assignStaffing({ ...base, projectId: null });
    expect(emit).not.toHaveBeenCalled();
  });

  it("moves A to B by declining Confirmed rows and deleting the roster row on A", async () => {
    await assignStaffing({ ...base, projectId: "pB", fromProjectId: "pA", domains: [{ domainId: "d1", level: "P2" }] });
    expect(db.staffingAssignment.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ projectId: { in: ["pB", "pA"] } }) }),
    );
    expect(db.staffingAssignment.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", staffingCycleId: "c1", projectId: "pA", status: "Confirmed" },
      data: { status: "Declined" },
    });
    expect(removeProjectAssignments).toHaveBeenCalledWith(
      { userId: "u1", projectId: "pA", termId: "t1" },
      { actorId: "lead", request: undefined },
      db,
    );
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { projectId: "pB", fromProjectId: "pA" } });
  });

  it("emits and publishes on every changing path", async () => {
    await assignStaffing({ ...base, projectId: null });
    await assignStaffing({ ...base, projectId: "pB", domains: [{ domainId: "d1", level: "P2" }] });
    expect(emit).toHaveBeenCalledTimes(2);
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(publishCycleChange).toHaveBeenCalledTimes(2);
    expect(publishCycleChange).toHaveBeenCalledWith("c1");
  });

  it("does not emit or publish when a write throws", async () => {
    db.staffingAssignment.create.mockRejectedValue(new Error("boom"));
    await expect(
      assignStaffing({ ...base, projectId: "pB", domains: [{ domainId: "d1", level: "P2" }] }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it.each([
    ["cycle", () => db.staffingCycle.findUnique.mockResolvedValue(null as never), 404],
    ["project", () => db.project.findUnique.mockResolvedValue(null as never), 404],
    ["domain", () => db.domain.count.mockResolvedValue(0), 400],
  ])("rejects a missing %s without writing", async (_n, arrange, status) => {
    arrange();
    await expect(
      assignStaffing({ ...base, projectId: "pB", domains: [{ domainId: "d1", level: "P2" }] }),
    ).rejects.toMatchObject({ status });
    expect(db.staffingAssignment.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("only counts staffable domains, so a system domain like Core is rejected", async () => {
    db.domain.count.mockResolvedValue(0);
    await expect(
      assignStaffing({ ...base, projectId: "pB", domains: [{ domainId: "domain_core_system", level: "P3" }] }),
    ).rejects.toMatchObject({ status: 400 });
    expect(db.domain.count).toHaveBeenCalledWith({
      where: { id: { in: ["domain_core_system"] }, isSystem: false },
    });
    expect(db.staffingAssignment.create).not.toHaveBeenCalled();
  });

  it("rejects with the possible-hire problem before any write", async () => {
    vi.mocked(possibleHireProblem).mockResolvedValue("A possible hire is placed at P1.");
    const domains = [{ domainId: "d1", level: "P2" as const }];
    await expect(assignStaffing({ ...base, projectId: "pB", domains })).rejects.toMatchObject({
      status: 400,
      message: "A possible hire is placed at P1.",
    });
    expect(possibleHireProblem).toHaveBeenCalledWith({ userId: "u1", termId: "t1", domains });
    expect(db.staffingAssignment.deleteMany).not.toHaveBeenCalled();
    expect(db.staffingAssignment.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("does not check possible hires when fully unassigning", async () => {
    await assignStaffing({ ...base, projectId: null });
    expect(possibleHireProblem).not.toHaveBeenCalled();
  });

  it("requires domains when assigning to a project", async () => {
    await expect(assignStaffing({ ...base, projectId: "pB" })).rejects.toBeInstanceOf(StaffingWriteError);
  });
});

describe("setDomainEligibility", () => {
  const args = { userId: "u1", domainId: "d1", level: "P3" as const, actorId: "lead" };
  beforeEach(() => {
    db.domain.findUnique.mockResolvedValue({ id: "d1", name: "dev", displayName: "Development" } as never);
    db.user.findUnique.mockResolvedValue({ id: "u1" } as never);
    db.domainEligibility.findFirst.mockResolvedValue(null);
  });

  it("writes through the notifying writer so admins hear about a promotion, and reports created", async () => {
    const out = await setDomainEligibility(args);
    expect(applyEligibilityWithNotify).toHaveBeenCalledWith({ userId: "u1", domainId: "d1", level: "P3", actorId: "lead", cycleId: null, request: undefined });
    expect(out).toEqual({ created: true, domainName: "Development" });
  });

  it("reports an existing row as not created", async () => {
    db.domainEligibility.findFirst.mockResolvedValue({ id: "de1" } as never);
    expect((await setDomainEligibility(args)).created).toBe(false);
  });

  it("without a cycle skips the live sync and publish", async () => {
    await setDomainEligibility(args);
    expect(db.staffingAssignment.findMany).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("refuses a system domain like Core", async () => {
    db.domain.findUnique.mockResolvedValue({ id: "domain_core_system", name: "Core", displayName: "Core", isSystem: true } as never);
    await expect(setDomainEligibility(args)).rejects.toMatchObject({ status: 400 });
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
  });

  it("with a cycle rewrites only affected projects and publishes", async () => {
    db.staffingAssignment.findMany.mockResolvedValue([
      { id: "a1", userId: "u1", projectId: "pA", domainId: "d1", level: "P1", status: "Proposed" },
      { id: "a2", userId: "u1", projectId: "pA", domainId: "d2", level: "P2", status: "Proposed" },
      { id: "a3", userId: "u1", projectId: "pB", domainId: "d2", level: "P2", status: "Proposed" },
    ] as never);
    db.staffingAssignment.deleteMany.mockResolvedValue({ count: 0 } as never);
    await setDomainEligibility({ ...args, cycleId: "c1" });
    expect(db.staffingAssignment.deleteMany).toHaveBeenCalledTimes(1);
    expect(db.staffingAssignment.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", staffingCycleId: "c1", projectId: "pA", status: "Proposed" },
    });
    const levels = db.staffingAssignment.create.mock.calls.map((c) => [c[0].data.domainId, c[0].data.level]);
    expect(levels).toEqual([["d1", "P3"], ["d2", "P2"]]);
    expect(publishCycleChange).toHaveBeenCalledWith("c1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.assignment.proposed",
      entityId: "u1",
      actor: { kind: "member", userId: "lead" },
      data: {
        cycleId: "c1",
        projectId: "pA",
        fromProjectId: null,
        domains: [
          { domainId: "d1", level: "P3" },
          { domainId: "d2", level: "P2" },
        ],
      },
      auditMetadata: { domainId: "d1", level: "P3" },
      request: undefined,
    });
  });

  it.each([
    ["domain", () => db.domain.findUnique.mockResolvedValue(null as never)],
    ["user", () => db.user.findUnique.mockResolvedValue(null as never)],
  ])("404s on a missing %s without writing", async (_n, arrange) => {
    arrange();
    await expect(setDomainEligibility(args)).rejects.toMatchObject({ status: 404 });
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
  });

  it("404s on a missing cycle", async () => {
    db.staffingCycle.findUnique.mockResolvedValue(null as never);
    await expect(setDomainEligibility({ ...args, cycleId: "gone" })).rejects.toMatchObject({ status: 404 });
  });
});
