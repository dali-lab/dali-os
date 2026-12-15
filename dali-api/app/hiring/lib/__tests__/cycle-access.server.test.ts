import { beforeEach, describe, expect, it, vi } from "vitest";

const roles = vi.hoisted(() => ({
  getUserRoles: vi.fn(),
  isCoreCycle: vi.fn(),
  isCycleAdmin: vi.fn(),
  isLeadOfDomain: vi.fn(),
}));
vi.mock("~/lib/roles", () => roles);

import { canManageCycle, requireCycleAccess, seesAllCycleDomains } from "~/hiring/lib/cycle-access.server";

const request = new Request("http://test.local/x", { method: "POST" });

beforeEach(() => {
  vi.clearAllMocks();
  roles.isCycleAdmin.mockResolvedValue(false);
  roles.isCoreCycle.mockResolvedValue(false);
  roles.isLeadOfDomain.mockResolvedValue(false);
  roles.getUserRoles.mockResolvedValue({ isAdmin: false, isCore: false, isDomainLead: false });
});

describe("canManageCycle", () => {
  it("passes the cycle admin with or without a domain", async () => {
    roles.isCycleAdmin.mockResolvedValue(true);
    expect(await canManageCycle("u1", "c1")).toBe(true);
    expect(await canManageCycle("u1", "c1", "d1")).toBe(true);
    expect(roles.isCycleAdmin).toHaveBeenCalledWith("u1", "c1");
  });

  it("passes a lead of the named domain on a cycle that is not a Lab members cycle", async () => {
    roles.isLeadOfDomain.mockResolvedValue(true);
    expect(await canManageCycle("u1", "c1", "d1")).toBe(true);
    expect(roles.isLeadOfDomain).toHaveBeenCalledWith("u1", "d1");
  });

  it("refuses a lead of another domain", async () => {
    roles.isLeadOfDomain.mockImplementation(async (_u: string, d: string) => d === "d-own");
    expect(await canManageCycle("u1", "c1", "d-other")).toBe(false);
  });

  it("refuses a domain lead when the action is not tied to a domain", async () => {
    roles.isLeadOfDomain.mockResolvedValue(true);
    expect(await canManageCycle("u1", "c1")).toBe(false);
    expect(await canManageCycle("u1", "c1", null)).toBe(false);
  });

  it("refuses a domain lead on a Lab members cycle, even for their own domain", async () => {
    roles.isCoreCycle.mockResolvedValue(true);
    roles.isLeadOfDomain.mockResolvedValue(true);
    expect(await canManageCycle("u1", "c1", "d1")).toBe(false);
  });
});

describe("requireCycleAccess", () => {
  it("returns nothing when the caller may manage the cycle", async () => {
    roles.isCycleAdmin.mockResolvedValue(true);
    expect(await requireCycleAccess(request, "u1", "c1")).toBeNull();
  });

  it("returns a 403 otherwise", async () => {
    const res = await requireCycleAccess(request, "u1", "c1", "d1");
    expect(res?.status).toBe(403);
  });
});

describe("seesAllCycleDomains", () => {
  it("is true for an admin on any cycle", async () => {
    roles.getUserRoles.mockResolvedValue({ isAdmin: true, isCore: true, isDomainLead: false });
    roles.isCoreCycle.mockResolvedValue(true);
    expect(await seesAllCycleDomains("u1", "c1")).toBe(true);
  });

  it.each([
    { isCore: true, isDomainLead: false },
    { isCore: false, isDomainLead: true },
  ])("is true for %o on a cycle that is not a Lab members cycle", async (flags) => {
    roles.getUserRoles.mockResolvedValue({ isAdmin: false, ...flags });
    expect(await seesAllCycleDomains("u1", "c1")).toBe(true);
  });

  it.each([
    { isCore: true, isDomainLead: false },
    { isCore: false, isDomainLead: true },
  ])("is false for %o on a Lab members cycle", async (flags) => {
    roles.getUserRoles.mockResolvedValue({ isAdmin: false, ...flags });
    roles.isCoreCycle.mockResolvedValue(true);
    expect(await seesAllCycleDomains("u1", "c1")).toBe(false);
  });

  it("is false for a plain reviewer", async () => {
    expect(await seesAllCycleDomains("u1", "c1")).toBe(false);
  });
});
