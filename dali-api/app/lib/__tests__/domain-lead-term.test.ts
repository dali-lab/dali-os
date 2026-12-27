import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { clearTtlCache } from "~/lib/ttl-cache";
import { activeDomainLeadWhere, getUserRoles, isDomainLead, isLeadOfDomain, leadDomainIds } from "~/lib/roles";

const mockPrisma = prisma as any;

const CURRENT = { id: "term-26w", sortKey: 20261 };
const PREVIOUS = { id: "term-25f" };

const RULE = {
  OR: [
    { termId: "term-26w" },
    { termId: "term-25f", domain: { domainLeadAssignments: { none: { termId: "term-26w" } } } },
  ],
};

function setTerms(current: typeof CURRENT | null, previous: typeof PREVIOUS | null) {
  mockPrisma.term = {
    findFirst: vi.fn(async (args: any) => {
      if (args?.where?.sortKey) return previous;
      if (args?.where?.endDate) return current;
      return null;
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearTtlCache();
  setTerms(CURRENT, PREVIOUS);
  mockPrisma.domainLeadAssignment = {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
  };
});

describe("activeDomainLeadWhere", () => {
  it("counts the current term, and the term before it only for a domain with no current-term lead", async () => {
    expect(await activeDomainLeadWhere()).toEqual(RULE);
  });

  it("looks up the term just before the current one by sort key", async () => {
    await activeDomainLeadWhere();
    expect(mockPrisma.term.findFirst).toHaveBeenCalledWith({
      where: { sortKey: { lt: 20261 } },
      orderBy: { sortKey: "desc" },
      select: { id: true },
    });
  });

  it("counts only the current term when there is no earlier term", async () => {
    setTerms(CURRENT, null);
    expect(await activeDomainLeadWhere()).toEqual({ termId: "term-26w" });
  });

  it("matches nothing when there are no terms", async () => {
    setTerms(null, null);
    expect(await activeDomainLeadWhere()).toEqual({ termId: { in: [] } });
  });

  it("never matches an assignment from an older term", async () => {
    const where = (await activeDomainLeadWhere()) as typeof RULE;
    const termIds = where.OR.map((clause) => clause.termId);
    expect(termIds).toEqual(["term-26w", "term-25f"]);
  });
});

describe("domain-lead checks use the term rule", () => {
  it("isDomainLead", async () => {
    mockPrisma.domainLeadAssignment.findFirst.mockResolvedValue({ id: "dla-1" });
    expect(await isDomainLead("u1")).toBe(true);
    expect(mockPrisma.domainLeadAssignment.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", ...RULE },
      select: { id: true },
    });
  });

  it("isDomainLead is false when no assignment matches the rule", async () => {
    expect(await isDomainLead("u1")).toBe(false);
  });

  it("isLeadOfDomain", async () => {
    mockPrisma.domainLeadAssignment.findFirst.mockResolvedValue({ id: "dla-1" });
    expect(await isLeadOfDomain("u1", "dom-design")).toBe(true);
    expect(mockPrisma.domainLeadAssignment.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", domainId: "dom-design", ...RULE },
      select: { id: true },
    });
  });

  it("isLeadOfDomain is false when no assignment matches the rule", async () => {
    expect(await isLeadOfDomain("u1", "dom-design")).toBe(false);
  });

  it("leadDomainIds", async () => {
    mockPrisma.domainLeadAssignment.findMany.mockResolvedValue([{ domainId: "dom-design" }, { domainId: "dom-dev" }]);
    expect(await leadDomainIds("u1")).toEqual(["dom-design", "dom-dev"]);
    expect(mockPrisma.domainLeadAssignment.findMany).toHaveBeenCalledWith({
      where: { userId: "u1", ...RULE },
      select: { domainId: true },
      distinct: ["domainId"],
    });
  });

  it("getUserRoles().isDomainLead", async () => {
    mockPrisma.dALIMember = { findUnique: vi.fn().mockResolvedValue({ id: "m1" }) };
    mockPrisma.adminMembership = { findUnique: vi.fn().mockResolvedValue(null) };
    mockPrisma.coreAssignment = { findFirst: vi.fn().mockResolvedValue(null) };
    mockPrisma.instructorAssignment = { findFirst: vi.fn().mockResolvedValue(null) };
    mockPrisma.cycleInterviewer = { findFirst: vi.fn().mockResolvedValue(null) };
    mockPrisma.user = { findUnique: vi.fn().mockResolvedValue({ membershipStatus: "Alumni", serviceAccount: null }) };

    expect((await getUserRoles("u1")).isDomainLead).toBe(false);
    expect(mockPrisma.domainLeadAssignment.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", ...RULE },
      select: { id: true },
    });
  });
});
