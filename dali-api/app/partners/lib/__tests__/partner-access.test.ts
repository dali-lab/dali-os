import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    partnerContact: { findUnique: vi.fn() },
    projectPartner: { findFirst: vi.fn() },
  },
}));

import { prisma } from "~/lib/db.server";
import {
  activeProjectPartnerWhere,
  partnerApplicationsWhere,
  partnerHasProjectAccess,
} from "../partner-access";

const mockPrisma = prisma as any;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("activeProjectPartnerWhere", () => {
  const now = new Date("2026-07-06T12:00:00Z");
  const where = activeProjectPartnerWhere(now);

  it("treats null dates as unbounded and bounds set dates around now", () => {
    expect(where).toEqual({
      AND: [
        { OR: [{ startedAt: null }, { startedAt: { lte: now } }] },
        { OR: [{ endedAt: null }, { endedAt: { gt: now } }] },
      ],
    });
  });
});

describe("partnerHasProjectAccess", () => {
  it("rejects users with no contact / no memberships without querying links", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue(null);
    expect(await partnerHasProjectAccess("user1", "proj1")).toBe(false);
    expect(mockPrisma.projectPartner.findFirst).not.toHaveBeenCalled();
  });

  it("rejects users whose contact has no active memberships", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue({ memberships: [] });
    expect(await partnerHasProjectAccess("user1", "proj1")).toBe(false);
    expect(mockPrisma.projectPartner.findFirst).not.toHaveBeenCalled();
  });

  it("allows partners whose org has an active link to the project", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue({
      memberships: [{ orgId: "org1" }],
    });
    mockPrisma.projectPartner.findFirst.mockResolvedValue({ id: "pp1" });
    expect(await partnerHasProjectAccess("user1", "proj1")).toBe(true);

    const arg = mockPrisma.projectPartner.findFirst.mock.calls[0][0];
    expect(arg.where.projectId).toBe("proj1");
    expect(arg.where.partnerOrgId).toEqual({ in: ["org1"] });
    expect(arg.where.project).toEqual({ status: { not: "Archived" } });
    expect(arg.where.OR).toEqual([{ startedAt: null }, { startedAt: { lte: expect.any(Date) } }]);
  });

  it("keeps access after the partnership ends", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue({
      memberships: [{ orgId: "org1" }],
    });
    mockPrisma.projectPartner.findFirst.mockResolvedValue({ id: "pp1" });
    await partnerHasProjectAccess("user1", "proj1");

    const arg = mockPrisma.projectPartner.findFirst.mock.calls[0][0];
    expect(JSON.stringify(arg.where)).not.toContain("endedAt");
  });

  it("rejects partners whose org has no active link", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue({
      memberships: [{ orgId: "org1" }],
    });
    mockPrisma.projectPartner.findFirst.mockResolvedValue(null);
    expect(await partnerHasProjectAccess("user1", "proj1")).toBe(false);
  });
});

describe("partnerApplicationsWhere", () => {
  it("is just the viewer's own applications when they belong to no org", () => {
    expect(partnerApplicationsWhere("c1", [])).toEqual({ OR: [{ applicantContactId: "c1" }] });
  });

  it("adds applications filed under the viewer's orgs and from current co-members only", () => {
    expect(partnerApplicationsWhere("c1", ["o1", "o2"])).toEqual({
      OR: [
        { applicantContactId: "c1" },
        { partnerOrgId: { in: ["o1", "o2"] } },
        { applicantContact: { memberships: { some: { orgId: { in: ["o1", "o2"] }, endedAt: null } } } },
      ],
    });
  });
});
