import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  projectTerm: { findMany: vi.fn() },
  partnerApplication: { findMany: vi.fn() },
  planningNote: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));

import { loadStaffingPlans } from "~/projects/lib/staffing-plan.server";

beforeEach(() => {
  vi.resetAllMocks();
  prisma.projectTerm.findMany.mockResolvedValue([]);
  prisma.partnerApplication.findMany.mockResolvedValue([]);
  prisma.planningNote.findMany.mockResolvedValue([]);
});

const args = {
  termId: "t27w",
  projectIds: ["p1"],
  roleRequests: [{ projectId: "p1", domainId: "ios", slots: 2 }],
  domainNames: new Map([["ios", "iOS"]]),
};

describe("loadStaffingPlans", () => {
  it("reads the term's PI, the newest deals and the notes for only the board's projects", async () => {
    prisma.projectTerm.findMany.mockResolvedValue([{ projectId: "p1", pi: { firstName: "Ada", lastName: "Lovelace" } }]);
    prisma.partnerApplication.findMany.mockResolvedValue([
      { resultingProjectId: "p1", continuesProjectId: null, fundingType: "DALI_GL", feeCents: 500_000 },
    ]);
    prisma.planningNote.findMany.mockResolvedValue([{ projectId: "p1", body: "Hardware heavy" }]);

    const plans = await loadStaffingPlans(args);

    expect(plans.p1).toEqual({
      spots: [{ domainId: "ios", name: "iOS", slots: 2 }],
      total: 2,
      pi: "Ada Lovelace",
      funding: { type: "DALI_GL", feeCents: 500_000 },
      note: "Hardware heavy",
    });
    expect(prisma.projectTerm.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { termId: "t27w", projectId: { in: ["p1"] }, piUserId: { not: null } } }),
    );
    expect(prisma.partnerApplication.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ resultingProjectId: { in: ["p1"] } }, { continuesProjectId: { in: ["p1"] } }] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
    );
    expect(prisma.planningNote.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: { in: ["p1"] } } }));
  });

  it("selects only the deal's funding fields, never contact or contract details", async () => {
    await loadStaffingPlans(args);
    expect(prisma.partnerApplication.findMany.mock.calls[0][0].select).toEqual({
      resultingProjectId: true,
      continuesProjectId: true,
      fundingType: true,
      feeCents: true,
    });
  });

  it("queries nothing with no projects", async () => {
    expect(await loadStaffingPlans({ ...args, projectIds: [] })).toEqual({});
    expect(prisma.projectTerm.findMany).not.toHaveBeenCalled();
    expect(prisma.partnerApplication.findMany).not.toHaveBeenCalled();
  });
});
